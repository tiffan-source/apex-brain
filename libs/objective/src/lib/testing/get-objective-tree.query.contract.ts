import { GetObjectiveTreeQuery } from '../bff/get-objective-tree.query';
import { Objective } from '../models/objective';
import { Task } from '../models/task';
import { ObjectiveRepository } from '../protocols/objective.repository';
import { TaskRepository } from '../protocols/task.repository';

/**
 * Ce qu'une implémentation de `GetObjectiveTreeQuery` donne à la suite de contrat : la lecture, et
 * de quoi remplir sa base par les ports du domaine (une insertion par geste, comme les cas d'usage).
 */
export type GetObjectiveTreeQueryContractWorld = {
  query: GetObjectiveTreeQuery;
  objectives: ObjectiveRepository;
  tasks: TaskRepository;
  /** Une personne neuve, qui n'a encore rien : chaque test a les siennes. */
  newPerson(label: string): Promise<string>;
  /** Un id neuf pour une ligne. */
  newId(prefix: string): string;
};

/**
 * Le contrat de `GetObjectiveTreeQuery`, ce que toute implémentation promet, quelle que soit sa
 * façon de lire : la doublure en mémoire et l'adaptateur Supabase passent la même suite. La façon
 * d'emboîter reste à chaque implémentation ; seul le résultat compte.
 */
export function describeGetObjectiveTreeQueryContract(
  implementation: string,
  createWorld: () => GetObjectiveTreeQueryContractWorld | Promise<GetObjectiveTreeQueryContractWorld>,
): void {
  describe(`GetObjectiveTreeQuery — contrat (${implementation})`, () => {
    let world: GetObjectiveTreeQueryContractWorld;

    beforeAll(async () => {
      world = await createWorld();
    });

    async function mainObjective(ownerId: string, title: string, fill?: (objective: Objective) => void) {
      const objective = new Objective(world.newId('o'), title);
      fill?.(objective);
      return world.objectives.insert(objective, ownerId);
    }

    async function stage(ownerId: string, parentId: string, title: string) {
      const objective = new Objective(world.newId('s'), title);
      objective.setParentId(parentId);
      return world.objectives.insert(objective, ownerId);
    }

    async function step(ownerId: string, holderId: string, title: string, done = false) {
      const task = new Task(world.newId('t'), title, 4, 2);
      task.setDone(done);
      return world.tasks.insert(task, holderId, ownerId);
    }

    it("rend un arbre vide à qui n'a rien", async () => {
      const alice = await world.newPerson('alice');

      await expect(world.query.execute({ ownerId: alice })).resolves.toEqual({ objectives: [] });
    });

    it('emboîte les étapes à toute profondeur et range chaque pas sous qui le porte', async () => {
      const alice = await world.newPerson('alice');
      const dueDate = new Date('2027-04-12T00:00:00.000Z');
      const root = await mainObjective(alice, 'Courir un marathon', (objective) => {
        objective.setDescription('Le marathon de Paris');
        objective.setWhy('Pour moi');
        objective.setDueDate(dueDate);
      });
      const body = await stage(alice, root.id, 'Préparer le corps');
      const legs = await stage(alice, body.id, 'Renforcer les jambes');
      const shoes = await step(alice, root.id, 'Acheter des chaussures', true);
      const squats = await step(alice, legs.id, 'Faire des squats');

      const tree = await world.query.execute({ ownerId: alice });

      expect(tree).toEqual({
        objectives: [
          {
            id: root.id,
            title: 'Courir un marathon',
            description: 'Le marathon de Paris',
            why: 'Pour moi',
            dueDate,
            done: false,
            tasks: [{ id: shoes.id, title: 'Acheter des chaussures', importance: 4, urgency: 2, done: true }],
            subObjectives: [
              {
                id: body.id,
                title: 'Préparer le corps',
                description: '',
                why: '',
                dueDate: null,
                done: false,
                tasks: [],
                subObjectives: [
                  {
                    id: legs.id,
                    title: 'Renforcer les jambes',
                    description: '',
                    why: '',
                    dueDate: null,
                    done: false,
                    tasks: [
                      { id: squats.id, title: 'Faire des squats', importance: 4, urgency: 2, done: false },
                    ],
                    subObjectives: [],
                  },
                ],
              },
            ],
          },
        ],
      });
    });

    it('rend `done` tel qu’il est enregistré, sans le déduire des pas', async () => {
      const alice = await world.newPerson('alice');
      const open = await mainObjective(alice, 'Pas fait, pas tous faits');
      await step(alice, open.id, 'Fait', true);
      const closed = await mainObjective(alice, 'Fait sans pas', (objective) => objective.setDone(true));

      const tree = await world.query.execute({ ownerId: alice });

      expect(tree.objectives.map((node) => [node.id, node.done])).toEqual([
        [open.id, false],
        [closed.id, true],
      ]);
    });

    it("range objectifs, étapes et pas dans l'ordre de création", async () => {
      const alice = await world.newPerson('alice');
      const first = await mainObjective(alice, 'Premier');
      const second = await mainObjective(alice, 'Second');
      const b = await stage(alice, first.id, 'B');
      const a = await stage(alice, first.id, 'A');
      const y = await step(alice, first.id, 'Y');
      const x = await step(alice, first.id, 'X');

      const tree = await world.query.execute({ ownerId: alice });

      expect(tree.objectives.map((node) => node.id)).toEqual([first.id, second.id]);
      expect(tree.objectives[0].subObjectives.map((node) => node.id)).toEqual([b.id, a.id]);
      expect(tree.objectives[0].tasks.map((task) => task.id)).toEqual([y.id, x.id]);
    });

    it("ne rend que l'arbre de la personne, jamais celui d'une autre", async () => {
      const alice = await world.newPerson('alice');
      const mallory = await world.newPerson('mallory');
      const mine = await mainObjective(alice, 'À Alice');
      await step(alice, mine.id, 'Pas d’Alice');
      const theirs = await mainObjective(mallory, 'À Mallory');
      await stage(mallory, theirs.id, 'Étape de Mallory');

      const aliceTree = await world.query.execute({ ownerId: alice });
      const malloryTree = await world.query.execute({ ownerId: mallory });

      expect(aliceTree.objectives.map((node) => node.id)).toEqual([mine.id]);
      expect(malloryTree.objectives.map((node) => node.id)).toEqual([theirs.id]);
      expect(malloryTree.objectives[0].tasks).toEqual([]);
    });
  });
}

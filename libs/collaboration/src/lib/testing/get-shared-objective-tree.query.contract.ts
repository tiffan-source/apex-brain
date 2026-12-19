import { GetSharedObjectiveTreeQuery } from '../bff/get-shared-objective-tree.query';
import { CollaborationRight } from '../models/right';

/** Une personne de la suite de contrat : son compte. */
export type ContractPerson = { id: string; email: string };

/** Un objectif principal, ou une étape avec `parentId`, à poser dans la base de l'implémentation. */
export type ContractObjective = {
  title: string;
  parentId?: string;
  description?: string;
  why?: string;
  dueDate?: Date;
  done?: boolean;
};

/** Un pas à poser sous un objectif ou une étape. */
export type ContractTask = {
  objectiveId: string;
  title: string;
  importance: number;
  urgency: number;
  done?: boolean;
};

/**
 * Ce qu'une implémentation de `GetSharedObjectiveTreeQuery` donne à la suite de contrat : la
 * lecture, et de quoi remplir sa base. Chaque ajout est une écriture à part, dans l'ordre des appels :
 * c'est l'ordre de création.
 */
export type GetSharedObjectiveTreeQueryContractWorld = {
  query: GetSharedObjectiveTreeQuery;
  /** Une personne neuve, qui n'a encore rien : chaque test a les siennes. */
  newPerson(label: string, options?: { displayName?: string }): Promise<ContractPerson>;
  /** Poser un objectif ou une étape au nom de son propriétaire, et rendre son id. */
  addObjective(ownerId: string, objective: ContractObjective): Promise<string>;
  /** Poser un pas au nom de son propriétaire, et rendre son id. */
  addTask(ownerId: string, task: ContractTask): Promise<string>;
  /** Faire de la personne une collaboratrice de l'objectif principal, avec ce droit. */
  share(
    objectiveId: string,
    ownerId: string,
    collaborator: ContractPerson,
    right: CollaborationRight,
  ): Promise<void>;
};

/**
 * Le contrat de `GetSharedObjectiveTreeQuery`, ce que toute implémentation promet, quelle que soit
 * sa façon de lire : la doublure en mémoire et l'adaptateur Supabase passent la même suite. La
 * façon d'emboîter reste à chaque implémentation ; seul le résultat compte.
 */
export function describeGetSharedObjectiveTreeQueryContract(
  implementation: string,
  createWorld: () =>
    GetSharedObjectiveTreeQueryContractWorld | Promise<GetSharedObjectiveTreeQueryContractWorld>,
): void {
  describe(`GetSharedObjectiveTreeQuery — contrat (${implementation})`, () => {
    let world: GetSharedObjectiveTreeQueryContractWorld;

    beforeAll(async () => {
      world = await createWorld();
    });

    const step = (objectiveId: string, title: string, done = false): ContractTask => ({
      objectiveId,
      title,
      importance: 4,
      urgency: 2,
      done,
    });

    it("rend une liste vide à qui ne collabore à rien, même s'il a ses propres objectifs", async () => {
      const alice = await world.newPerson('alice');
      await world.addObjective(alice.id, { title: 'À Alice' });

      await expect(world.query.execute({ collaboratorId: alice.id })).resolves.toEqual({ objectives: [] });
    });

    it("rend à la collaboratrice l'arbre entier, avec son droit et le propriétaire", async () => {
      const alice = await world.newPerson('alice', { displayName: 'Alice Martin' });
      const bob = await world.newPerson('bob');
      const dueDate = new Date('2027-04-12T00:00:00.000Z');
      const root = await world.addObjective(alice.id, {
        title: 'Courir un marathon',
        description: 'Le marathon de Paris',
        why: 'Pour moi',
        dueDate,
      });
      const body = await world.addObjective(alice.id, { title: 'Préparer le corps', parentId: root });
      const legs = await world.addObjective(alice.id, { title: 'Renforcer les jambes', parentId: body });
      const shoes = await world.addTask(alice.id, step(root, 'Acheter des chaussures', true));
      const squats = await world.addTask(alice.id, step(legs, 'Faire des squats'));
      await world.share(root, alice.id, bob, 'write');

      const tree = await world.query.execute({ collaboratorId: bob.id });

      expect(tree).toEqual({
        objectives: [
          {
            id: root,
            title: 'Courir un marathon',
            description: 'Le marathon de Paris',
            why: 'Pour moi',
            dueDate,
            done: false,
            right: 'write',
            owner: { name: 'Alice Martin', email: alice.email },
            tasks: [{ id: shoes, title: 'Acheter des chaussures', importance: 4, urgency: 2, done: true }],
            subObjectives: [
              {
                id: body,
                title: 'Préparer le corps',
                description: '',
                why: '',
                dueDate: null,
                done: false,
                tasks: [],
                subObjectives: [
                  {
                    id: legs,
                    title: 'Renforcer les jambes',
                    description: '',
                    why: '',
                    dueDate: null,
                    done: false,
                    tasks: [
                      { id: squats, title: 'Faire des squats', importance: 4, urgency: 2, done: false },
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

    it("donne l'adresse du propriétaire pour nom quand il n'en a pas", async () => {
      const alice = await world.newPerson('alice');
      const bob = await world.newPerson('bob');
      const root = await world.addObjective(alice.id, { title: 'Sans nom affiché' });
      await world.share(root, alice.id, bob, 'read');

      const tree = await world.query.execute({ collaboratorId: bob.id });

      expect(tree.objectives[0].owner).toEqual({ name: alice.email, email: alice.email });
    });

    it('rend chaque arbre partagé avec son droit et son propriétaire, par ordre de création', async () => {
      const alice = await world.newPerson('alice', { displayName: 'Alice' });
      const carol = await world.newPerson('carol', { displayName: 'Carol' });
      const bob = await world.newPerson('bob');
      const first = await world.addObjective(alice.id, { title: 'Premier' });
      const second = await world.addObjective(carol.id, { title: 'Second' });
      // Partagés dans l'autre ordre : c'est la création de l'objectif qui range, pas le partage.
      await world.share(second, carol.id, bob, 'write');
      await world.share(first, alice.id, bob, 'read');

      const tree = await world.query.execute({ collaboratorId: bob.id });

      expect(tree.objectives.map((node) => [node.id, node.right, node.owner.name])).toEqual([
        [first, 'read', 'Alice'],
        [second, 'write', 'Carol'],
      ]);
    });

    it("range étapes et pas dans l'ordre de création", async () => {
      const alice = await world.newPerson('alice');
      const bob = await world.newPerson('bob');
      const root = await world.addObjective(alice.id, { title: 'Objectif' });
      const b = await world.addObjective(alice.id, { title: 'B', parentId: root });
      const a = await world.addObjective(alice.id, { title: 'A', parentId: root });
      const y = await world.addTask(alice.id, step(root, 'Y'));
      const x = await world.addTask(alice.id, step(root, 'X'));
      await world.share(root, alice.id, bob, 'read');

      const [shared] = (await world.query.execute({ collaboratorId: bob.id })).objectives;

      expect(shared.subObjectives.map((node) => node.id)).toEqual([b, a]);
      expect(shared.tasks.map((task) => task.id)).toEqual([y, x]);
    });

    it('rend `done` tel qu’il est enregistré, sans le déduire des pas', async () => {
      const alice = await world.newPerson('alice');
      const bob = await world.newPerson('bob');
      const open = await world.addObjective(alice.id, { title: 'Pas fait, pas tous faits' });
      await world.addTask(alice.id, step(open, 'Fait', true));
      const closed = await world.addObjective(alice.id, { title: 'Fait sans pas', done: true });
      await world.share(open, alice.id, bob, 'read');
      await world.share(closed, alice.id, bob, 'read');

      const tree = await world.query.execute({ collaboratorId: bob.id });

      expect(tree.objectives.map((node) => [node.id, node.done])).toEqual([
        [open, false],
        [closed, true],
      ]);
    });

    it("ne rend que les arbres où la personne collabore : ni ceux des autres, ni les siens, ni ceux d'une autre collaboratrice", async () => {
      const alice = await world.newPerson('alice');
      const bob = await world.newPerson('bob');
      const mallory = await world.newPerson('mallory');
      const sharedWithBob = await world.addObjective(alice.id, { title: 'Partagé avec Bob' });
      const sharedWithMallory = await world.addObjective(alice.id, { title: 'Partagé avec Mallory' });
      await world.addObjective(alice.id, { title: 'Gardé pour Alice' });
      await world.addObjective(bob.id, { title: 'À Bob' });
      await world.share(sharedWithBob, alice.id, bob, 'read');
      await world.share(sharedWithMallory, alice.id, mallory, 'write');

      const bobTree = await world.query.execute({ collaboratorId: bob.id });
      const aliceTree = await world.query.execute({ collaboratorId: alice.id });

      expect(bobTree.objectives.map((node) => node.id)).toEqual([sharedWithBob]);
      expect(aliceTree.objectives).toEqual([]);
    });
  });
}

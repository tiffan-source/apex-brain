import { Body, Controller, Inject, Module, Param, Patch } from '@nestjs/common';
import { seedCollaboration, seedInvitation } from '@org/collaboration/testing';
import { ObjectiveRepository, RenameObjectiveUsecase } from '@org/objective';
import { seedObjective, seedTask } from '@org/objective/testing';
import { OwnerId } from '../../src/tree-access/tree-access.decorators';
import { unwrap } from '../../src/http/result';
import { objectiveTreeResponseSchema } from '../../src/objectives/bff/objective-tree.schemas';
import type { TestApp } from '../support/test-app';
import { createTestApp } from '../support/test-app';

/**
 * Une route qui n'existe que dans ce test : elle vise un arbre et appelle une vraie commande avec
 * `@OwnerId()`, mais son auteur a oublié `@TreeAccess`. Elle traverse toute l'app (gardes globales,
 * filtre d'erreurs).
 */
@Controller('tree-access-probe')
class UndeclaredProbeController {
  constructor(@Inject(RenameObjectiveUsecase) private readonly renameObjective: RenameObjectiveUsecase) {}

  @Patch(':objectiveId/rename')
  async rename(
    @OwnerId() ownerId: string,
    @Param('objectiveId') objectiveId: string,
    @Body() body: { title: string },
  ) {
    return unwrap(await this.renameObjective.execute({ objectiveId, title: body.title, ownerId }));
  }
}

@Module({
  controllers: [UndeclaredProbeController],
  providers: [
    {
      provide: RenameObjectiveUsecase,
      useFactory: (repository: ObjectiveRepository) => new RenameObjectiveUsecase(repository),
      inject: [ObjectiveRepository],
    },
  ],
})
class UndeclaredProbeModule {}

type Call = { method: 'post' | 'patch' | 'delete' | 'get'; path: string; body?: object };

/** Les routes qui créent ou changent quelque chose dans un arbre : elles exigent l'écriture. */
const WRITE_ROUTES: Array<[string, Call]> = [
  ['addSubObjective', { method: 'post', path: '/v2/objectives/o1/sub-objectives', body: { title: 'Étape' } }],
  [
    'addTaskToObjective',
    { method: 'post', path: '/v2/objectives/s1/tasks', body: { title: 'Pas', importance: 3, urgency: 3 } },
  ],
  ['renameObjective', { method: 'patch', path: '/v2/objectives/o1/rename', body: { title: 'Renommé' } }],
  ['clarifyObjective', { method: 'patch', path: '/v2/objectives/s1/clarify', body: { why: 'Parce que' } }],
  [
    'setObjectiveDeadline',
    { method: 'patch', path: '/v2/objectives/o1/set-deadline', body: { dueDate: '2027-04-01' } },
  ],
  ['removeObjectiveDeadline', { method: 'patch', path: '/v2/objectives/s1/remove-deadline' }],
  ['renameTask', { method: 'patch', path: '/v2/tasks/t1/rename', body: { title: 'Renommé' } }],
  [
    'reprioritizeTask',
    { method: 'patch', path: '/v2/tasks/t1/reprioritize', body: { importance: 5, urgency: 1 } },
  ],
  ['moveTask', { method: 'patch', path: '/v2/tasks/t1/move', body: { objectiveId: 'o1' } }],
  ['completeTask', { method: 'patch', path: '/v2/tasks/t1/complete' }],
  ['reopenTask', { method: 'patch', path: '/v2/tasks/t1/reopen' }],
];

/** Ce que le propriétaire reste seul à faire dans l'arbre : effacer. */
const OWNER_TREE_ROUTES: Array<[string, Call]> = [
  ['deleteObjective', { method: 'delete', path: '/v2/objectives/s1' }],
  ['deleteTask', { method: 'delete', path: '/v2/tasks/t1' }],
];

/**
 * Ce que le propriétaire reste seul à faire pour ouvrir son arbre : inviter. La route déclenche un
 * workflow et répond `202` : pour une personne étrangère, c'est le workflow qui refuse, pas la route.
 */
const INVITE_ROUTE: [string, Call] = [
  'inviteCollaborator',
  {
    method: 'post',
    path: '/v2/objectives/o1/invitations',
    body: { email: 'nouveau@apex.test', right: 'read' },
  },
];

/**
 * Ce que le propriétaire reste seul à faire sur ses invitations et ses collaborateurs, avec le code
 * du 404 qu'y reçoit une personne étrangère : c'est le domaine collaboration qui lui répond.
 */
const OWNER_COLLABORATION_ROUTES: Array<[string, Call, string]> = [
  [
    'cancelInvitation',
    { method: 'delete', path: '/v2/objectives/o1/invitations/i1' },
    'INVITATION_NOT_FOUND',
  ],
  [
    'changeCollaboratorRight',
    { method: 'patch', path: '/v2/objectives/o1/collaborators/CAROL/change-right', body: { right: 'write' } },
    'COLLABORATOR_NOT_FOUND',
  ],
  [
    'removeCollaborator',
    { method: 'delete', path: '/v2/objectives/o1/collaborators/CAROL' },
    'COLLABORATOR_NOT_FOUND',
  ],
];

const OWNER_ROUTES: Array<[string, Call]> = [
  ...OWNER_TREE_ROUTES,
  INVITE_ROUTE,
  ...OWNER_COLLABORATION_ROUTES.map(([operationId, route]): [string, Call] => [operationId, route]),
];

describe("v2 — le droit d'un collaborateur, à l'entrée de l'API (e2e)", () => {
  let t: TestApp;
  let alice: ReturnType<TestApp['signIn']>;
  let bob: ReturnType<TestApp['signIn']>;
  let carol: ReturnType<TestApp['signIn']>;
  let mallory: ReturnType<TestApp['signIn']>;

  beforeEach(async () => {
    t = await createTestApp({}, { modules: [UndeclaredProbeModule] });
    // Alice possède l'arbre ; Bob y écrit, Carol le lit, Mallory y est étrangère. Tous sont premium :
    // le rôle n'explique donc aucun refus ici.
    alice = t.signIn('alice@apex.test', ['premium'], { displayName: 'Alice Martin' });
    bob = t.signIn('bob@apex.test', ['premium']);
    carol = t.signIn('carol@apex.test', ['premium']);
    mallory = t.signIn('mallory@apex.test', ['premium']);

    seedObjective(t.objectives.db, { id: 'o1', ownerId: alice.id, title: 'Courir un marathon' });
    seedObjective(t.objectives.db, {
      id: 's1',
      ownerId: alice.id,
      parentId: 'o1',
      title: 'Préparer le corps',
    });
    seedTask(t.objectives.db, { id: 't1', ownerId: alice.id, objectiveId: 's1', title: 'Courir 5 km' });
    // Un autre objectif d'Alice, que personne ne partage.
    seedObjective(t.objectives.db, { id: 'o2', ownerId: alice.id, title: 'Apprendre le piano' });
    seedTask(t.objectives.db, { id: 't2', ownerId: alice.id, objectiveId: 'o2' });

    seedCollaboration(t.collaboration.db, { objectiveId: 'o1', collaboratorId: bob.id, right: 'write' });
    seedCollaboration(t.collaboration.db, { objectiveId: 'o1', collaboratorId: carol.id, right: 'read' });
    seedInvitation(t.collaboration.db, {
      id: 'i1',
      objectiveId: 'o1',
      email: 'dave@apex.test',
      right: 'read',
    });
  });

  afterEach(() => t.close());

  /** Appeler une route au nom de quelqu'un. `CAROL` dans le chemin vaut l'id de Carol. */
  const call = (who: { authorization: string }, { method, path, body }: Call) =>
    t.http()[method](path.replace('CAROL', carol.id)).set('Authorization', who.authorization).send(body);

  const treeOf = async (who: { authorization: string }) =>
    objectiveTreeResponseSchema.parse(
      (await t.http().get('/v2/bff/objective-tree').set('Authorization', who.authorization)).body,
    );

  describe("un collaborateur en écriture crée et change dans l'arbre", () => {
    it.each(WRITE_ROUTES)('%s lui réussit', async (_operationId, route) => {
      const response = await call(bob, route);

      expect([200, 201]).toContain(response.status);
    });

    it("ce qu'il ajoute apparaît dans l'arbre du propriétaire, et lui appartient", async () => {
      const stage = await call(bob, {
        method: 'post',
        path: '/v2/objectives/o1/sub-objectives',
        body: { title: 'Trouver une course' },
      });
      const task = await call(bob, {
        method: 'post',
        path: `/v2/objectives/${stage.body.id}/tasks`,
        body: { title: "S'inscrire", importance: 4, urgency: 2 },
      });
      await call(bob, { method: 'patch', path: '/v2/tasks/t1/complete' });

      expect(stage.status).toBe(201);
      expect(task.status).toBe(201);

      const [marathon] = (await treeOf(alice)).objectives;
      expect(marathon.subObjectives.map((node) => node.title)).toEqual([
        'Préparer le corps',
        'Trouver une course',
      ]);
      expect(marathon.subObjectives[0].tasks).toMatchObject([{ id: 't1', done: true }]);
      expect(marathon.subObjectives[1].tasks).toMatchObject([
        { title: "S'inscrire", importance: 4, urgency: 2 },
      ]);

      // Rien ne dit que c'est Bob qui l'a ajouté : tout est à Alice, et rien n'entre dans l'arbre de Bob.
      expect(t.objectives.db.objectives.get(stage.body.id)?.ownerId).toBe(alice.id);
      expect(t.objectives.db.tasks.get(task.body.id)?.ownerId).toBe(alice.id);
      expect(await treeOf(bob)).toEqual({ objectives: [] });
    });

    it("déplace un pas dans l'arbre, jamais vers un autre objectif du propriétaire (OBJECTIVE_NOT_FOUND)", async () => {
      const inside = await call(bob, {
        method: 'patch',
        path: '/v2/tasks/t1/move',
        body: { objectiveId: 'o1' },
      });
      const outside = await call(bob, {
        method: 'patch',
        path: '/v2/tasks/t1/move',
        body: { objectiveId: 'o2' },
      });

      expect(inside.status).toBe(200);
      expect(outside.status).toBe(404);
      expect(outside.body.error.code).toBe('OBJECTIVE_NOT_FOUND');
      expect(t.objectives.db.tasks.get('t1')?.objectiveId).toBe('o1');
    });
  });

  describe('un collaborateur en lecture ne crée ni ne change rien', () => {
    it.each(WRITE_ROUTES)('%s lui répond 403 WRITE_RIGHT_REQUIRED', async (_operationId, route) => {
      const before = JSON.stringify(await treeOf(alice));

      const response = await call(carol, route);

      expect(response.status).toBe(403);
      expect(response.body).toEqual({ error: { code: 'WRITE_RIGHT_REQUIRED', message: expect.any(String) } });
      expect(JSON.stringify(await treeOf(alice))).toBe(before);
    });
  });

  describe('un collaborateur, quel que soit son droit, laisse au propriétaire ce qui lui revient', () => {
    it.each(OWNER_ROUTES)(
      '%s répond 403 OWNER_ONLY, en écriture comme en lecture',
      async (_operationId, route) => {
        for (const collaborator of [bob, carol]) {
          const response = await call(collaborator, route);

          expect(response.status).toBe(403);
          expect(response.body).toEqual({ error: { code: 'OWNER_ONLY', message: expect.any(String) } });
        }

        // Rien n'a bougé : l'étape, le pas, l'invitation et le droit de Carol sont toujours là, et aucun
        // workflow n'a été déclenché.
        expect(t.published).toEqual([]);
        expect(t.objectives.db.objectives.has('s1')).toBe(true);
        expect(t.objectives.db.tasks.has('t1')).toBe(true);
        expect(t.collaboration.db.invitationsOf('o1').map((invitation) => invitation.id)).toEqual(['i1']);
        expect(t.collaboration.db.collaborationsOf('o1')).toMatchObject([
          { collaboratorId: bob.id, right: 'write' },
          { collaboratorId: carol.id, right: 'read' },
        ]);
      },
    );

    it.each(OWNER_ROUTES)('%s reste ouvert au propriétaire', async (_operationId, route) => {
      const response = await call(alice, route);

      expect([200, 201, 202, 204]).toContain(response.status);
    });
  });

  describe('une personne étrangère reçoit 404, comme avant : le domaine du geste lui répond', () => {
    it.each([...WRITE_ROUTES, ...OWNER_TREE_ROUTES])('%s', async (_operationId, route) => {
      const response = await call(mallory, route);

      expect(response.status).toBe(404);
      expect(['OBJECTIVE_NOT_FOUND', 'TASK_NOT_FOUND']).toContain(response.body.error.code);
    });

    it.each(OWNER_COLLABORATION_ROUTES)('%s', async (_operationId, route, code) => {
      const response = await call(mallory, route);

      expect(response.status).toBe(404);
      expect(response.body.error.code).toBe(code);
    });

    it("inviteCollaborator : sa demande est prise comme une autre (202), et c'est le workflow qui la refuse", async () => {
      const [, route] = INVITE_ROUTE;

      const response = await call(mallory, route);

      // La réponse ne dit rien de l'objectif, pas même s'il existe : seulement l'id de la demande.
      expect(response.status).toBe(202);
      expect(Object.keys(response.body)).toEqual(['requestId']);

      // Pour elle, l'objectif est introuvable : le workflow le dit, à elle, par son événement.
      const outcome = await vi.waitFor(() => {
        const event = t.published.find(
          ({ payload }) => (payload as { requestId?: string }).requestId === response.body.requestId,
        );
        expect(event).toBeDefined();
        return event;
      });
      expect(outcome).toMatchObject({
        type: 'collaboration-invitation.invitation.failed',
        payload: { userId: mallory.id, objectiveId: 'o1', code: 'OBJECTIVE_NOT_FOUND' },
      });
      expect(t.collaboration.db.invitationsOf('o1').map((invitation) => invitation.id)).toEqual(['i1']);
    });

    it('un collaborateur est un étranger sur les autres objectifs du propriétaire', async () => {
      const rename = await call(bob, {
        method: 'patch',
        path: '/v2/objectives/o2/rename',
        body: { title: 'Volé' },
      });
      const complete = await call(bob, { method: 'patch', path: '/v2/tasks/t2/complete' });
      const participants = await call(bob, { method: 'get', path: '/v2/bff/objectives/o2/participants' });

      expect(rename.status).toBe(404);
      expect(complete.status).toBe(404);
      expect(participants.status).toBe(404);
      expect(t.objectives.db.objectives.get('o2')?.title).toBe('Apprendre le piano');
    });
  });

  describe("une route qui vise un arbre sans déclarer ce qu'elle exige", () => {
    const probe: Call = {
      method: 'patch',
      path: '/v2/tree-access-probe/o1/rename',
      body: { title: 'Renommé' },
    };

    it('reste fermée aux collaborateurs : ils y sont des étrangers (404)', async () => {
      for (const collaborator of [bob, carol]) {
        const response = await call(collaborator, probe);

        expect(response.status).toBe(404);
        expect(response.body.error.code).toBe('OBJECTIVE_NOT_FOUND');
      }
      expect(t.objectives.db.objectives.get('o1')?.title).toBe('Courir un marathon');
    });

    it('sert toujours le propriétaire', async () => {
      const response = await call(alice, probe);

      expect(response.status).toBe(200);
      expect(t.objectives.db.objectives.get('o1')?.title).toBe('Renommé');
    });

    it("la conversation, l'assistant et le focus du jour n'en déclarent pas : fermés aux collaborateurs", async () => {
      const conversation = await call(bob, { method: 'get', path: '/v2/objectives/o1/conversation' });
      const assistant = await call(bob, { method: 'get', path: '/v2/objectives/o1/assistant' });
      const focus = await call(bob, { method: 'get', path: '/v2/tasks/today-focus' });

      expect(conversation.status).toBe(404);
      expect(conversation.body.error.code).toBe('CONVERSATION_NOT_FOUND');
      expect(assistant.status).toBe(404);
      expect(assistant.body.error.code).toBe('CONVERSATION_NOT_FOUND');
      // Les pas d'un objectif partagé n'entrent pas dans le focus du jour du collaborateur.
      expect(focus.status).toBe(200);
      expect(focus.body).toEqual([]);
    });
  });

  describe('la place est relue à chaque requête', () => {
    const write: Call = { method: 'patch', path: '/v2/tasks/t1/complete' };
    const read: Call = { method: 'get', path: '/v2/bff/objectives/o1/participants' };

    it('un droit changé compte dès la requête suivante', async () => {
      const changeRight = (collaboratorId: string, right: string) =>
        call(alice, {
          method: 'patch',
          path: `/v2/objectives/o1/collaborators/${collaboratorId}/change-right`,
          body: { right },
        });

      expect((await call(bob, write)).status).toBe(200);

      expect((await changeRight(bob.id, 'read')).status).toBe(200);
      const refused = await call(bob, write);
      expect(refused.status).toBe(403);
      expect(refused.body.error.code).toBe('WRITE_RIGHT_REQUIRED');
      expect((await call(bob, read)).status).toBe(200);

      expect((await changeRight(carol.id, 'write')).status).toBe(200);
      expect((await call(carol, write)).status).toBe(200);
    });

    it("après son départ, l'ancien collaborateur reçoit 404 sur toutes les routes de l'arbre", async () => {
      const left = await call(bob, { method: 'post', path: '/v2/objectives/o1/leave' });
      expect(left.status).toBe(204);

      for (const route of [write, read, { method: 'delete', path: '/v2/tasks/t1' } as Call]) {
        expect((await call(bob, route)).status).toBe(404);
      }
      // Ce qu'il y a dans l'arbre reste au propriétaire.
      expect(t.objectives.db.tasks.has('t1')).toBe(true);
    });

    it('après son retrait aussi', async () => {
      const removed = await call(alice, {
        method: 'delete',
        path: `/v2/objectives/o1/collaborators/${carol.id}`,
      });
      expect(removed.status).toBe(204);

      for (const route of [write, read]) {
        expect((await call(carol, route)).status).toBe(404);
      }
    });
  });

  it('exige une personne connectée avant de regarder sa place', async () => {
    const response = await t.http().patch('/v2/tasks/t1/complete');

    expect(response.status).toBe(401);
    expect(response.body.error.code).toBe('UNAUTHENTICATED');
  });
});

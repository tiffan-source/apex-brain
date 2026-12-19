import { seedCollaboration, seedInvitation } from '@org/collaboration/testing';
import { seedObjective, seedTask } from '@org/objective/testing';
import {
  acceptedInvitationResponseSchema,
  collaboratorRightResponseSchema,
  invitationResponseSchema,
  invitationsResponseSchema,
  participantsResponseSchema,
  sharedObjectiveTreeResponseSchema,
} from '../../src/collaboration/collaboration.schemas';
import { objectiveTreeResponseSchema } from '../../src/objectives/bff/objective-tree.schemas';
import type { TestApp } from '../support/test-app';
import { createTestApp } from '../support/test-app';

describe('v2 — collaboration sur un objectif : gestes et lectures (e2e)', () => {
  let t: TestApp;
  let alice: ReturnType<TestApp['signIn']>;
  let bob: ReturnType<TestApp['signIn']>;
  let mallory: ReturnType<TestApp['signIn']>;

  beforeEach(async () => {
    t = await createTestApp();
    alice = t.signIn('alice@apex.test', ['premium'], { displayName: 'Alice Martin' });
    // Bob a un compte standard, sans nom : son nom affiché est son adresse.
    bob = t.signIn('bob@apex.test');
    mallory = t.signIn('mallory@apex.test');

    seedObjective(t.objectives.db, {
      id: 'o1',
      ownerId: alice.id,
      title: 'Courir un marathon',
      why: 'Pour moi',
      dueDate: new Date('2027-04-01T00:00:00.000Z'),
    });
    seedObjective(t.objectives.db, {
      id: 's1',
      ownerId: alice.id,
      parentId: 'o1',
      title: 'Préparer le corps',
    });
    seedTask(t.objectives.db, {
      id: 't1',
      ownerId: alice.id,
      objectiveId: 's1',
      title: 'Courir 5 km',
      importance: 4,
      urgency: 2,
    });
    seedObjective(t.objectives.db, { id: 'o2', ownerId: alice.id, title: 'Apprendre le piano' });
  });

  afterEach(() => t.close());

  const as = (who: { authorization: string }) => ({
    get: (path: string) => t.http().get(path).set('Authorization', who.authorization),
    post: (path: string, body?: object) =>
      t.http().post(path).set('Authorization', who.authorization).send(body),
    patch: (path: string, body?: object) =>
      t.http().patch(path).set('Authorization', who.authorization).send(body),
    delete: (path: string) => t.http().delete(path).set('Authorization', who.authorization),
  });

  const invite = (who: { authorization: string }, objectiveId: string, body: object) =>
    as(who).post(`/v2/objectives/${objectiveId}/invitations`, body);

  it("de l'invitation au départ : l'invité ne voit rien avant d'accepter, puis tout l'arbre, puis plus rien", async () => {
    // Alice invite Bob, qui a un compte : aucun e-mail ne part.
    const invited = await invite(alice, 'o1', { email: 'bob@apex.test', right: 'write' });
    expect(invited.status).toBe(201);
    const invitation = invitationResponseSchema.parse(invited.body);
    expect(invitation).toEqual({
      id: expect.any(String),
      objectiveId: 'o1',
      email: 'bob@apex.test',
      right: 'write',
      createdAt: expect.any(String),
    });
    expect(t.invitation.emailSender.outbox).toEqual([]);

    // Bob voit qui l'invite, le titre et le droit proposé, et rien de l'arbre.
    const received = await as(bob).get('/v2/bff/invitations');
    expect(received.status).toBe(200);
    expect(invitationsResponseSchema.parse(received.body)).toEqual({
      invitations: [
        {
          id: invitation.id,
          objectiveTitle: 'Courir un marathon',
          right: 'write',
          invitedBy: { name: 'Alice Martin', email: 'alice@apex.test' },
          createdAt: invitation.createdAt,
        },
      ],
    });
    expect((await as(bob).get('/v2/bff/shared-objective-tree')).body).toEqual({ objectives: [] });
    expect((await as(bob).get('/v2/bff/objectives/o1/participants')).status).toBe(404);
    expect((await as(bob).patch('/v2/tasks/t1/complete')).status).toBe(404);

    // Il accepte : il est collaborateur avec le droit proposé.
    const accepted = await as(bob).post(`/v2/invitations/${invitation.id}/accept`);
    expect(accepted.status).toBe(200);
    expect(acceptedInvitationResponseSchema.parse(accepted.body)).toEqual({
      objectiveId: 'o1',
      right: 'write',
    });
    expect((await as(bob).get('/v2/bff/invitations')).body).toEqual({ invitations: [] });

    // L'objectif partagé arrive avec tout son arbre, son droit et son propriétaire.
    const shared = await as(bob).get('/v2/bff/shared-objective-tree');
    expect(shared.status).toBe(200);
    expect(sharedObjectiveTreeResponseSchema.parse(shared.body)).toEqual({
      objectives: [
        {
          id: 'o1',
          title: 'Courir un marathon',
          description: '',
          why: 'Pour moi',
          dueDate: '2027-04-01T00:00:00.000Z',
          done: false,
          tasks: [],
          subObjectives: [
            {
              id: 's1',
              title: 'Préparer le corps',
              description: '',
              why: '',
              dueDate: null,
              done: false,
              tasks: [{ id: 't1', title: 'Courir 5 km', importance: 4, urgency: 2, done: false }],
              subObjectives: [],
            },
          ],
          right: 'write',
          owner: { name: 'Alice Martin', email: 'alice@apex.test' },
        },
      ],
    });
    expect((await as(bob).patch('/v2/tasks/t1/complete')).status).toBe(200);

    // Il quitte l'objectif : il disparaît de ses objectifs partagés.
    expect((await as(bob).post('/v2/objectives/o1/leave')).status).toBe(204);
    expect((await as(bob).get('/v2/bff/shared-objective-tree')).body).toEqual({ objectives: [] });
    expect(t.objectives.db.tasks.get('t1')?.done).toBe(true);
  });

  describe('inviter (inviteCollaborator)', () => {
    it("envoie un e-mail à l'adresse qui n'a pas de compte, et rend la même réponse", async () => {
      const response = await invite(alice, 'o1', { email: '  Nouveau@Apex.Test ', right: 'read' });

      expect(response.status).toBe(201);
      expect(invitationResponseSchema.parse(response.body)).toEqual({
        id: expect.any(String),
        objectiveId: 'o1',
        email: 'nouveau@apex.test',
        right: 'read',
        createdAt: expect.any(String),
      });
      const composed = await t.invitation.emailComposer.compose({
        invitedBy: { name: 'Alice Martin', email: 'alice@apex.test' },
        objectiveTitle: 'Courir un marathon',
      });
      expect(t.invitation.emailSender.outbox).toEqual([{ to: 'nouveau@apex.test', ...composed }]);
    });

    it('est réservé aux comptes premium et admin (403 FORBIDDEN), sur leur propre objectif', async () => {
      const standard = t.signIn('standard@apex.test');
      const admin = t.signIn('admin@apex.test', ['admin']);
      seedObjective(t.objectives.db, { id: 'std', ownerId: standard.id });
      seedObjective(t.objectives.db, { id: 'adm', ownerId: admin.id });

      const refused = await invite(standard, 'std', { email: 'bob@apex.test', right: 'read' });
      expect(refused.status).toBe(403);
      expect(refused.body).toEqual({ error: { code: 'FORBIDDEN', message: expect.any(String) } });
      expect(t.collaboration.db.invitationsOf('std')).toEqual([]);

      expect((await invite(admin, 'adm', { email: 'bob@apex.test', right: 'read' })).status).toBe(201);
    });

    it('un propriétaire redevenu standard garde ses invitations et ses collaborateurs, et peut toujours réduire un accès', async () => {
      const former = t.signIn('ancien-premium@apex.test');
      seedObjective(t.objectives.db, { id: 'f1', ownerId: former.id });
      seedInvitation(t.collaboration.db, {
        id: 'i-f1',
        objectiveId: 'f1',
        email: 'dave@apex.test',
        right: 'read',
      });
      seedCollaboration(t.collaboration.db, { objectiveId: 'f1', collaboratorId: bob.id, right: 'write' });
      seedCollaboration(t.collaboration.db, { objectiveId: 'f1', collaboratorId: mallory.id, right: 'read' });

      const changed = await as(former).patch(`/v2/objectives/f1/collaborators/${bob.id}/change-right`, {
        right: 'read',
      });
      const removed = await as(former).delete(`/v2/objectives/f1/collaborators/${mallory.id}`);
      const cancelled = await as(former).delete('/v2/objectives/f1/invitations/i-f1');

      expect(changed.status).toBe(200);
      expect(removed.status).toBe(204);
      expect(cancelled.status).toBe(204);
      expect(t.collaboration.db.collaborationsOf('f1')).toMatchObject([
        { collaboratorId: bob.id, right: 'read' },
      ]);
      expect(t.collaboration.db.invitationsOf('f1')).toEqual([]);
    });

    it("un invité standard est invité, accepte et collabore : aucun rôle n'est exigé de lui", async () => {
      seedInvitation(t.collaboration.db, {
        id: 'i-bob',
        objectiveId: 'o1',
        email: 'bob@apex.test',
        right: 'write',
      });

      expect((await as(bob).post('/v2/invitations/i-bob/accept')).status).toBe(200);
      expect((await as(bob).patch('/v2/tasks/t1/complete')).status).toBe(200);
    });

    it('valide le corps : une adresse et un droit connus (400 VALIDATION_ERROR)', async () => {
      for (const body of [
        { email: 'pas-une-adresse', right: 'read' },
        { email: 'bob@apex.test', right: 'admin' },
        { email: 'bob@apex.test' },
        { right: 'read' },
      ]) {
        const response = await invite(alice, 'o1', body);

        expect(response.status).toBe(400);
        expect(response.body.error.code).toBe('VALIDATION_ERROR');
      }
      expect(t.collaboration.db.invitationsOf('o1')).toEqual([]);
    });
  });

  it('répondre à une invitation : refuser la fait disparaître, sans collaboration (declineInvitation)', async () => {
    seedInvitation(t.collaboration.db, {
      id: 'i-bob',
      objectiveId: 'o1',
      email: 'bob@apex.test',
      right: 'read',
    });

    const declined = await as(bob).post('/v2/invitations/i-bob/decline');

    expect(declined.status).toBe(204);
    expect(declined.body).toEqual({});
    expect(t.collaboration.db.invitationsOf('o1')).toEqual([]);
    expect(t.collaboration.db.collaborationsOf('o1')).toEqual([]);
    expect((await as(bob).get('/v2/bff/shared-objective-tree')).body).toEqual({ objectives: [] });
  });

  it('les gestes du propriétaire : annuler, changer un droit, retirer (cancelInvitation, changeCollaboratorRight, removeCollaborator)', async () => {
    seedInvitation(t.collaboration.db, {
      id: 'i-dave',
      objectiveId: 'o1',
      email: 'dave@apex.test',
      right: 'read',
    });
    seedCollaboration(t.collaboration.db, { objectiveId: 'o1', collaboratorId: bob.id, right: 'read' });

    const cancelled = await as(alice).delete('/v2/objectives/o1/invitations/i-dave');
    expect(cancelled.status).toBe(204);
    expect(t.collaboration.db.invitationsOf('o1')).toEqual([]);

    const changed = await as(alice).patch(`/v2/objectives/o1/collaborators/${bob.id}/change-right`, {
      right: 'write',
    });
    expect(changed.status).toBe(200);
    expect(collaboratorRightResponseSchema.strict().parse(changed.body)).toEqual({ id: bob.id, right: 'write' });

    const invalid = await as(alice).patch(`/v2/objectives/o1/collaborators/${bob.id}/change-right`, {
      right: 'owner',
    });
    expect(invalid.status).toBe(400);
    expect(invalid.body.error.code).toBe('VALIDATION_ERROR');

    const removed = await as(alice).delete(`/v2/objectives/o1/collaborators/${bob.id}`);
    expect(removed.status).toBe(204);
    expect(t.collaboration.db.collaborationsOf('o1')).toEqual([]);
  });

  describe('chaque refus a son code et son statut', () => {
    beforeEach(() => {
      seedInvitation(t.collaboration.db, {
        id: 'i-dave',
        objectiveId: 'o1',
        email: 'dave@apex.test',
        right: 'read',
      });
      seedCollaboration(t.collaboration.db, { objectiveId: 'o1', collaboratorId: bob.id, right: 'write' });
    });

    it.each([
      [409, 'NOT_A_MAIN_OBJECTIVE', () => invite(alice, 's1', { email: 'nouveau@apex.test', right: 'read' })],
      [409, 'CANNOT_INVITE_YOURSELF', () => invite(alice, 'o1', { email: 'Alice@Apex.Test', right: 'read' })],
      [409, 'ALREADY_INVITED', () => invite(alice, 'o1', { email: 'DAVE@apex.test', right: 'write' })],
      [409, 'ALREADY_COLLABORATOR', () => invite(alice, 'o1', { email: 'bob@apex.test', right: 'read' })],
      // Qui ne collabore pas n'a rien à quitter : une personne étrangère, et la propriétaire elle-même.
      [404, 'COLLABORATOR_NOT_FOUND', () => as(mallory).post('/v2/objectives/o1/leave')],
      [404, 'COLLABORATOR_NOT_FOUND', () => as(alice).post('/v2/objectives/o1/leave')],
      [
        404,
        'OBJECTIVE_NOT_FOUND',
        () => invite(alice, 'inconnu', { email: 'nouveau@apex.test', right: 'read' }),
      ],
      // L'invitation est sur o1, pas sur o2 : introuvable depuis l'autre objectif.
      [404, 'INVITATION_NOT_FOUND', () => as(alice).delete('/v2/objectives/o2/invitations/i-dave')],
      // Pour une personne étrangère, il n'y a ni invitation à annuler, ni collaborateur à régler.
      [404, 'INVITATION_NOT_FOUND', () => as(mallory).delete('/v2/objectives/o1/invitations/i-dave')],
      [
        404,
        'COLLABORATOR_NOT_FOUND',
        () => as(mallory).patch(`/v2/objectives/o1/collaborators/${bob.id}/change-right`, { right: 'read' }),
      ],
      [404, 'COLLABORATOR_NOT_FOUND', () => as(mallory).delete(`/v2/objectives/o1/collaborators/${bob.id}`)],
      // Elle n'est pas faite à l'adresse de Mallory.
      [404, 'INVITATION_NOT_FOUND', () => as(mallory).post('/v2/invitations/i-dave/accept')],
      [404, 'INVITATION_NOT_FOUND', () => as(mallory).post('/v2/invitations/i-dave/decline')],
      [
        404,
        'COLLABORATOR_NOT_FOUND',
        () =>
          as(alice).patch(`/v2/objectives/o1/collaborators/${mallory.id}/change-right`, { right: 'read' }),
      ],
      [
        404,
        'COLLABORATOR_NOT_FOUND',
        () => as(alice).delete(`/v2/objectives/o1/collaborators/${mallory.id}`),
      ],
    ])('%i %s', async (status, code, request) => {
      const response = await request();

      expect(response.status).toBe(status);
      expect(response.body).toEqual({ error: { code, message: expect.any(String) } });
    });

    it("500 FAIL_TO_SEND_INVITATION quand l'e-mail ne part pas : aucune invitation ne reste", async () => {
      t.invitation.emailSender.failure = new Error("Le service d'e-mail est en panne");

      const response = await invite(alice, 'o1', { email: 'nouveau@apex.test', right: 'read' });

      expect(response.status).toBe(500);
      expect(response.body).toEqual({
        error: { code: 'FAIL_TO_SEND_INVITATION', message: expect.any(String) },
      });
      // Le message ne dit rien de la panne du service d'e-mail.
      expect(response.body.error.message).not.toContain('en panne');
      expect(t.collaboration.db.invitationsOf('o1').map((invitation) => invitation.email)).toEqual([
        'dave@apex.test',
      ]);
    });
  });

  describe('les participants (getObjectiveParticipants)', () => {
    beforeEach(() => {
      seedCollaboration(t.collaboration.db, { objectiveId: 'o1', collaboratorId: bob.id, right: 'write' });
      seedCollaboration(t.collaboration.db, { objectiveId: 'o1', collaboratorId: mallory.id, right: 'read' });
      seedInvitation(t.collaboration.db, {
        id: 'i-dave',
        objectiveId: 'o1',
        email: 'dave@apex.test',
        right: 'read',
      });
    });

    it('le propriétaire voit ses collaborateurs et ses invitations en attente', async () => {
      const response = await as(alice).get('/v2/bff/objectives/o1/participants');

      expect(response.status).toBe(200);
      expect(participantsResponseSchema.parse(response.body)).toEqual({
        owner: { id: alice.id, name: 'Alice Martin', email: 'alice@apex.test' },
        collaborators: [
          { id: bob.id, name: 'bob@apex.test', email: 'bob@apex.test', right: 'write' },
          { id: mallory.id, name: 'mallory@apex.test', email: 'mallory@apex.test', right: 'read' },
        ],
        pendingInvitations: [
          { id: 'i-dave', email: 'dave@apex.test', right: 'read', createdAt: expect.any(String) },
        ],
      });
    });

    it('un collaborateur, même en lecture, voit les autres participants, jamais les invitations en attente', async () => {
      for (const collaborator of [bob, mallory]) {
        const response = await as(collaborator).get('/v2/bff/objectives/o1/participants');

        expect(response.status).toBe(200);
        const participants = participantsResponseSchema.parse(response.body);
        expect(participants.owner).toEqual({ id: alice.id, name: 'Alice Martin', email: 'alice@apex.test' });
        expect(participants.collaborators.map((collaborator) => collaborator.id)).toEqual([
          bob.id,
          mallory.id,
        ]);
        expect(participants.pendingInvitations).toEqual([]);
      }
    });

    it("une étape n'a pas de participants à elle, et une personne étrangère ne trouve rien (404 OBJECTIVE_NOT_FOUND)", async () => {
      const stranger = t.signIn('etrangere@apex.test');

      for (const response of [
        await as(alice).get('/v2/bff/objectives/s1/participants'),
        await as(bob).get('/v2/bff/objectives/s1/participants'),
        await as(stranger).get('/v2/bff/objectives/o1/participants'),
        await as(alice).get('/v2/bff/objectives/inconnu/participants'),
      ]) {
        expect(response.status).toBe(404);
        expect(response.body.error.code).toBe('OBJECTIVE_NOT_FOUND');
      }
    });
  });

  describe('les objectifs partagés, à part des siens (getSharedObjectiveTree)', () => {
    it('ne rend que les arbres où la personne collabore, et `objective-tree` ne rend toujours que les siens', async () => {
      seedObjective(t.objectives.db, { id: 'b1', ownerId: bob.id, title: 'Lire' });
      seedObjective(t.objectives.db, { id: 'm1', ownerId: mallory.id, title: 'Secret' });
      seedCollaboration(t.collaboration.db, { objectiveId: 'o1', collaboratorId: bob.id, right: 'read' });

      const shared = sharedObjectiveTreeResponseSchema.parse(
        (await as(bob).get('/v2/bff/shared-objective-tree')).body,
      );
      const own = objectiveTreeResponseSchema.parse((await as(bob).get('/v2/bff/objective-tree')).body);

      // Ni l'autre objectif d'Alice (o2), ni celui de Mallory, ni le sien.
      expect(shared.objectives.map((objective) => objective.id)).toEqual(['o1']);
      expect(shared.objectives[0]).toMatchObject({ right: 'read', owner: { email: 'alice@apex.test' } });
      expect(own.objectives.map((objective) => objective.id)).toEqual(['b1']);

      // Pour la propriétaire, rien ne change : ses objectifs dans sa liste, partagés ou non, et aucun partagé avec elle.
      const aliceOwn = objectiveTreeResponseSchema.parse(
        (await as(alice).get('/v2/bff/objective-tree')).body,
      );
      expect(aliceOwn.objectives.map((objective) => objective.id)).toEqual(['o1', 'o2']);
      expect((await as(alice).get('/v2/bff/shared-objective-tree')).body).toEqual({ objectives: [] });
    });
  });

  it('les invitations ne se lisent que par leur destinataire (getInvitations)', async () => {
    seedInvitation(t.collaboration.db, {
      id: 'i-bob',
      objectiveId: 'o1',
      email: 'bob@apex.test',
      right: 'read',
    });

    expect((await as(mallory).get('/v2/bff/invitations')).body).toEqual({ invitations: [] });
    expect((await as(alice).get('/v2/bff/invitations')).body).toEqual({ invitations: [] });
    expect((await as(bob).get('/v2/bff/invitations')).body.invitations).toHaveLength(1);
  });

  it('exige une personne connectée', async () => {
    for (const response of [
      await t.http().post('/v2/objectives/o1/invitations').send({ email: 'bob@apex.test', right: 'read' }),
      await t.http().post('/v2/invitations/i1/accept'),
      await t.http().get('/v2/bff/shared-objective-tree'),
      await t.http().get('/v2/bff/objectives/o1/participants'),
      await t.http().get('/v2/bff/invitations'),
    ]) {
      expect(response.status).toBe(401);
      expect(response.body.error.code).toBe('UNAUTHENTICATED');
    }
  });
});

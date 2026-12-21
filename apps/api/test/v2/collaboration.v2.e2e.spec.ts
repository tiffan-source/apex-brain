import { Logger } from '@nestjs/common';
import type { InvitationOutcomeEvent } from '@org/collaboration-invitation';
import { COLLABORATION_INVITATION_EVENTS, InviteCollaboratorWorkflow } from '@org/collaboration-invitation';
import { seedCollaboration, seedInvitation } from '@org/collaboration/testing';
import { seedObjective, seedTask } from '@org/objective/testing';
import {
  acceptedInvitationResponseSchema,
  collaboratorRightResponseSchema,
  invitationRequestResponseSchema,
  invitationsResponseSchema,
  participantsResponseSchema,
  sharedObjectiveTreeResponseSchema,
} from '../../src/collaboration/collaboration.schemas';
import { objectiveTreeResponseSchema } from '../../src/objectives/bff/objective-tree.schemas';
import type { TestApp } from '../support/test-app';
import { createTestApp } from '../support/test-app';

const SUCCEEDED = COLLABORATION_INVITATION_EVENTS.invitationSucceeded;
const FAILED = COLLABORATION_INVITATION_EVENTS.invitationFailed;

describe('v2 — collaboration sur un objectif : gestes et lectures (e2e)', () => {
  let t: TestApp;
  let closed: boolean;
  let alice: ReturnType<TestApp['signIn']>;
  let bob: ReturnType<TestApp['signIn']>;
  let mallory: ReturnType<TestApp['signIn']>;

  beforeEach(async () => {
    t = await createTestApp();
    closed = false;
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

  afterEach(async () => {
    vi.restoreAllMocks();
    if (!closed) await t.close();
  });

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

  /**
   * L'issue d'une demande d'invitation, telle que l'application l'apprend : l'événement que le workflow
   * publie, une fois l'invitation faite, refusée ou en panne. La réponse de la route ne la dit pas.
   */
  const outcomeOf = (requestId: string) =>
    vi.waitFor(() => {
      const outcome = t.published.find(
        (event) => (event.payload as { requestId?: string }).requestId === requestId,
      );
      expect(outcome, `l'issue de la demande ${requestId}`).toBeDefined();
      return outcome as InvitationOutcomeEvent;
    });

  /** Demander une invitation (`202`), puis attendre son issue. */
  const invited = async (who: { authorization: string }, objectiveId: string, body: object) => {
    const response = await invite(who, objectiveId, body);
    expect(response.status).toBe(202);
    return outcomeOf(invitationRequestResponseSchema.parse(response.body).requestId);
  };

  const invitationEmailsOf = (objectiveId: string) =>
    t.collaboration.db.invitationsOf(objectiveId).map((invitation) => invitation.email);

  it("de l'invitation au départ : l'invité ne voit rien avant d'accepter, puis tout l'arbre, puis plus rien", async () => {
    // Alice demande l'invitation de Bob : la route prend la demande, sans rien dire de son issue.
    const requested = await invite(alice, 'o1', { email: 'bob@apex.test', right: 'write' });
    expect(requested.status).toBe(202);
    const { requestId } = invitationRequestResponseSchema.strict().parse(requested.body);

    // L'issue arrive par l'événement du workflow. Bob a un compte : aucun e-mail ne part.
    const outcome = await outcomeOf(requestId);
    if (outcome.type !== SUCCEEDED) throw new Error(`Invitation refusée : ${outcome.payload.code}`);
    expect(outcome).toEqual({
      id: expect.any(String),
      type: 'collaboration-invitation.invitation.succeeded',
      payload: { requestId, userId: alice.id, objectiveId: 'o1', invitationId: expect.any(String) },
    });
    expect(t.invitation.emailSender.outbox).toEqual([]);

    // Alice la retrouve parmi les invitations en attente de son objectif : celle que l'événement nomme.
    const pending = participantsResponseSchema.parse(
      (await as(alice).get('/v2/bff/objectives/o1/participants')).body,
    ).pendingInvitations;
    expect(pending).toEqual([
      {
        id: outcome.payload.invitationId,
        email: 'bob@apex.test',
        right: 'write',
        createdAt: expect.any(String),
      },
    ]);
    const [invitation] = pending;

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
    it("prend la demande et répond 202 avec son id, sans attendre la fin de l'invitation", async () => {
      // Le domaine objectif ne répond pas au workflow : l'invitation ne dépasse pas sa première étape.
      vi.spyOn(t.objectives.objectiveRepository, 'findById').mockReturnValue(new Promise(() => undefined));

      const response = await invite(alice, 'o1', { email: 'nouveau@apex.test', right: 'read' });

      expect(response.status).toBe(202);
      expect(invitationRequestResponseSchema.strict().parse(response.body)).toEqual({
        requestId: expect.any(String),
      });
      // Rien n'est encore fait, ni annoncé : la route n'a attendu ni l'un ni l'autre.
      expect(t.app.get(InviteCollaboratorWorkflow).activeInstanceCount).toBe(1);
      expect(t.published).toEqual([]);
      expect(invitationEmailsOf('o1')).toEqual([]);
    });

    it("envoie un e-mail à l'adresse qui n'a pas de compte, et répond la même chose qu'elle en ait un ou non", async () => {
      const withAccount = await invite(alice, 'o1', { email: 'bob@apex.test', right: 'read' });
      const withoutAccount = await invite(alice, 'o1', { email: '  Nouveau@Apex.Test ', right: 'read' });

      for (const response of [withAccount, withoutAccount]) {
        expect(response.status).toBe(202);
        expect(Object.keys(response.body)).toEqual(['requestId']);
        await expect(outcomeOf(response.body.requestId)).resolves.toMatchObject({ type: SUCCEEDED });
      }

      expect(invitationEmailsOf('o1')).toEqual(['bob@apex.test', 'nouveau@apex.test']);
      const composed = await t.invitation.emailComposer.compose({
        invitedBy: { name: 'Alice Martin', email: 'alice@apex.test' },
        objectiveTitle: 'Courir un marathon',
      });
      expect(t.invitation.emailSender.outbox).toEqual([{ to: 'nouveau@apex.test', ...composed }]);
    });

    it('garde la trace de chaque demande terminée, invitée ou refusée, et plus aucune instance en mémoire', async () => {
      const done = await invited(alice, 'o1', { email: 'bob@apex.test', right: 'write' });
      const refused = await invited(alice, 'o1', { email: 'bob@apex.test', right: 'read' });
      await vi.waitFor(() => expect(t.app.get(InviteCollaboratorWorkflow).activeInstanceCount).toBe(0));

      await expect(t.invitationStates.findById(done.payload.requestId)).resolves.toMatchObject({
        value: 'Invited',
        context: {
          objectiveId: 'o1',
          ownerId: alice.id,
          invitation: { email: 'bob@apex.test' },
          failure: null,
        },
        persistedSnapshot: { status: 'done' },
      });
      await expect(t.invitationStates.findById(refused.payload.requestId)).resolves.toMatchObject({
        value: 'NotInvited',
        context: { failure: { code: 'ALREADY_INVITED', step: 'CheckingInvitee' } },
        persistedSnapshot: { status: 'done' },
      });
    });

    it('est réservé aux comptes premium et admin (403 FORBIDDEN), sur leur propre objectif', async () => {
      const standard = t.signIn('standard@apex.test');
      const admin = t.signIn('admin@apex.test', ['admin']);
      seedObjective(t.objectives.db, { id: 'std', ownerId: standard.id });
      seedObjective(t.objectives.db, { id: 'adm', ownerId: admin.id });

      const refused = await invite(standard, 'std', { email: 'bob@apex.test', right: 'read' });
      expect(refused.status).toBe(403);
      expect(refused.body).toEqual({ error: { code: 'FORBIDDEN', message: expect.any(String) } });
      // Refusée à l'entrée : le workflow n'a rien lancé, il n'a donc rien à annoncer.
      expect(t.published).toEqual([]);

      await expect(invited(admin, 'adm', { email: 'bob@apex.test', right: 'read' })).resolves.toMatchObject({
        type: SUCCEEDED,
      });
      expect(invitationEmailsOf('std')).toEqual([]);
      expect(invitationEmailsOf('adm')).toEqual(['bob@apex.test']);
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
      expect(t.published).toEqual([]);
      expect(t.collaboration.db.invitationsOf('o1')).toEqual([]);
    });

    it("répond 500 quand la demande ne peut pas être prise en compte : rien n'est lancé, rien n'est annoncé", async () => {
      const logged = vi.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
      vi.spyOn(t.invitationStates, 'findById').mockRejectedValueOnce(new Error('Firestore indisponible'));

      const response = await invite(alice, 'o1', { email: 'bob@apex.test', right: 'read' });

      expect(response.status).toBe(500);
      // Le détail de la panne reste au serveur.
      expect(response.body).toEqual({
        error: { code: 'UNKNOWN_ERROR', message: 'An unexpected error occurred' },
      });
      expect(logged).toHaveBeenCalledWith('UNKNOWN_ERROR: Firestore indisponible');
      expect(t.app.get(InviteCollaboratorWorkflow).activeInstanceCount).toBe(0);
      expect(t.published).toEqual([]);
      expect(invitationEmailsOf('o1')).toEqual([]);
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
    expect(collaboratorRightResponseSchema.strict().parse(changed.body)).toEqual({
      id: bob.id,
      right: 'write',
    });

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
      // Qui ne collabore pas n'a rien à quitter : une personne étrangère, et la propriétaire elle-même.
      [404, 'COLLABORATOR_NOT_FOUND', () => as(mallory).post('/v2/objectives/o1/leave')],
      [404, 'COLLABORATOR_NOT_FOUND', () => as(alice).post('/v2/objectives/o1/leave')],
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

    it.each([
      ['NOT_A_MAIN_OBJECTIVE', 's1', 'nouveau@apex.test'],
      ['CANNOT_INVITE_YOURSELF', 'o1', 'Alice@Apex.Test'],
      ['ALREADY_INVITED', 'o1', 'DAVE@apex.test'],
      ['ALREADY_COLLABORATOR', 'o1', 'bob@apex.test'],
      ['OBJECTIVE_NOT_FOUND', 'inconnu', 'nouveau@apex.test'],
    ])(
      "%s : un refus de l'invitation n'est pas la réponse de la route (202), le workflow le publie",
      async (code, objectiveId, email) => {
        const warned = vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);

        const response = await invite(alice, objectiveId, { email, right: 'read' });

        expect(response.status).toBe(202);
        const { requestId } = invitationRequestResponseSchema.strict().parse(response.body);
        await expect(outcomeOf(requestId)).resolves.toEqual({
          id: expect.any(String),
          type: 'collaboration-invitation.invitation.failed',
          payload: {
            requestId,
            userId: alice.id,
            objectiveId,
            code,
            step: expect.any(String),
            message: expect.any(String),
          },
        });
        // Rien de plus qu'avant la demande.
        expect(invitationEmailsOf('o1')).toEqual(['dave@apex.test']);
        // L'API le note sans alarme : il ne se voit dans aucune réponse.
        await vi.waitFor(() =>
          expect(warned).toHaveBeenCalledWith(
            expect.stringContaining(
              `Invitation request ${requestId} on objective ${objectiveId}: ${code} during `,
            ),
          ),
        );
      },
    );

    it("FAIL_TO_SEND_INVITATION quand l'e-mail ne part pas : publié par le workflow, journalisé en erreur, et aucune invitation ne reste", async () => {
      const logged = vi.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
      const warned = vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
      t.invitation.emailSender.failure = new Error("Le service d'e-mail est en panne");

      const outcome = await invited(alice, 'o1', { email: 'nouveau@apex.test', right: 'read' });

      expect(outcome).toMatchObject({
        type: FAILED,
        payload: { code: 'FAIL_TO_SEND_INVITATION', step: 'SendingEmail' },
      });
      // L'événement ne dit rien de la panne du service d'e-mail.
      expect(JSON.stringify(outcome)).not.toContain('en panne');
      expect(invitationEmailsOf('o1')).toEqual(['dave@apex.test']);
      // Une panne, pas un refus : la route en répondait `500`, l'API la journalise donc en erreur.
      const line = expect.stringContaining(
        `Invitation request ${outcome.payload.requestId} on objective o1: ` +
          'FAIL_TO_SEND_INVITATION during SendingEmail: ',
      );
      await vi.waitFor(() => expect(logged).toHaveBeenCalledWith(line));
      expect(warned).not.toHaveBeenCalledWith(line);
    });

    it("une panne de l'invitation est journalisée en erreur, avec son détail, qui ne sort pas du serveur", async () => {
      const logged = vi.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
      t.invitation.emailComposer.failure = new Error('Missing e-mail template');

      const response = await invite(alice, 'o1', { email: 'nouveau@apex.test', right: 'read' });
      const outcome = await outcomeOf(response.body.requestId);

      expect(response.status).toBe(202);
      expect(JSON.stringify(response.body)).not.toContain('template');
      expect(outcome).toMatchObject({
        type: FAILED,
        payload: { code: 'UNKNOWN_ERROR', step: 'WritingEmail' },
      });
      await vi.waitFor(() =>
        expect(logged).toHaveBeenCalledWith(
          `Invitation request ${response.body.requestId} on objective o1: ` +
            'UNKNOWN_ERROR during WritingEmail: Missing e-mail template',
        ),
      );
      expect(invitationEmailsOf('o1')).toEqual(['dave@apex.test']);
    });
  });

  it("publie encore, à l'arrêt du serveur, l'issue d'une invitation qui s'achève, et garde son état final", async () => {
    // Le stockage des états ne répond plus : l'invitation se fait, mais ni son état final ni son issue
    // ne sont encore partis.
    let release: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => (release = resolve));
    const save = t.invitationStates.save.bind(t.invitationStates);
    vi.spyOn(t.invitationStates, 'save').mockImplementation(async (state) => {
      await gate;
      return save(state);
    });

    const response = await invite(alice, 'o1', { email: 'bob@apex.test', right: 'read' });
    expect(response.status).toBe(202);
    await vi.waitFor(() => expect(invitationEmailsOf('o1')).toEqual(['bob@apex.test']));
    expect(t.published).toEqual([]);

    // L'arrêt en est au workflow, qui attend ses sauvegardes : le stockage répond de nouveau.
    const shutdown = vi.spyOn(t.app.get(InviteCollaboratorWorkflow), 'shutdown');
    closed = true;
    const closing = t.close();
    await vi.waitFor(() => expect(shutdown).toHaveBeenCalled());
    release();
    await closing;

    expect(t.published).toMatchObject([
      { type: SUCCEEDED, payload: { requestId: response.body.requestId, objectiveId: 'o1' } },
    ]);
    await expect(t.invitationStates.findById(response.body.requestId)).resolves.toMatchObject({
      value: 'Invited',
      persistedSnapshot: { status: 'done' },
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

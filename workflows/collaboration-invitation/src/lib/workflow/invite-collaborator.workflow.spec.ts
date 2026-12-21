import { CancelInvitationUsecase, DeclineInvitationUsecase } from '@org/collaboration';
import { seedInvitation } from '@org/collaboration/testing';
import { COLLABORATION_INVITATION_EVENTS } from '../events/invitation-events';
import { createWorkflowHarness, silentLogger } from '../testing/workflow.harness';

const SUCCEEDED = COLLABORATION_INVITATION_EVENTS.invitationSucceeded;
const FAILED = COLLABORATION_INVITATION_EVENTS.invitationFailed;

/**
 * Dans ces tests, `request` est le geste tel que l'API l'appelle : il rend la demande prise en compte.
 * `invite` fait ce geste puis attend l'issue comme le reste de l'application l'apprend : par l'événement
 * que le workflow publie.
 */
describe('InviteCollaboratorWorkflow : inviter un collaborateur', () => {
  beforeEach(() => {
    silentLogger.errors.length = 0;
  });

  describe('le geste déclenche, sans attendre la fin de l’invitation', () => {
    it('rend la demande prise en compte avant même la première étape : ni issue, ni attente', async () => {
      const { workflow, deps, db, events, request } = createWorkflowHarness();
      // Le domaine objectif ne répond pas : l'invitation ne dépasse pas sa première étape.
      const reading = vi.spyOn(deps.objectives, 'findById').mockReturnValue(new Promise(() => undefined));

      const result = await request({
        objectiveId: 'o1',
        email: 'nouveau@apex.test',
        right: 'read',
        ownerId: 'alice',
      });

      // Le geste ne rend que l'id de la demande : rien de l'invitation, qui n'existe pas encore.
      expect(result).toEqual({ success: true, data: { requestId: 'request-1' } });
      expect(reading).toHaveBeenCalledTimes(1);
      expect(workflow.activeInstanceCount).toBe(1);
      expect(events).toEqual([]);
      expect(db.allInvitations()).toEqual([]);
      await workflow.shutdown();
    });

    it("rend la même chose pour une demande qui sera refusée : un refus n'est jamais la réponse du geste", async () => {
      const { request, outcomeOf } = createWorkflowHarness();

      const result = await request({
        objectiveId: 'm1',
        email: 'nouveau@apex.test',
        right: 'read',
        ownerId: 'alice',
      });

      expect(result).toEqual({ success: true, data: { requestId: 'request-1' } });
      await expect(outcomeOf('request-1')).resolves.toMatchObject({
        type: FAILED,
        payload: { code: 'OBJECTIVE_NOT_FOUND' },
      });
    });

    it("échoue quand la demande ne peut pas être prise en compte : le stockage des états ne répond pas, rien n'est lancé", async () => {
      const { workflow, deps, db, events, workflowStates, request } = createWorkflowHarness();
      vi.spyOn(workflowStates, 'findById').mockRejectedValue(new Error('Stockage injoignable'));
      const reading = vi.spyOn(deps.objectives, 'findById');

      const result = await request({
        objectiveId: 'o1',
        email: 'nouveau@apex.test',
        right: 'read',
        ownerId: 'alice',
      });

      expect(result).toEqual({
        success: false,
        error: { code: 'UNKNOWN_ERROR', message: 'Stockage injoignable', metadata: undefined },
      });
      expect(reading).not.toHaveBeenCalled();
      expect(workflow.activeInstanceCount).toBe(0);
      expect(events).toEqual([]);
      expect(db.allInvitations()).toEqual([]);
    });
  });

  describe("l'issue, publiée par le workflow", () => {
    it("une invitation faite : un événement dit la demande, la personne, l'objectif et l'invitation enregistrée", async () => {
      const { db, events, invite } = createWorkflowHarness();

      const outcome = await invite({
        objectiveId: 'o1',
        email: 'nouveau@apex.test',
        right: 'read',
        ownerId: 'alice',
      });

      expect(outcome).toEqual({
        id: 'event-1',
        type: 'collaboration-invitation.invitation.succeeded',
        payload: { requestId: 'request-1', userId: 'alice', objectiveId: 'o1', invitationId: 'invitation-1' },
      });
      // Une issue par demande, et rien d'autre : la machine n'annonce pas ses étapes.
      expect(events).toEqual([outcome]);
      expect(db.invitationsOf('o1')).toMatchObject([
        {
          id: 'invitation-1',
          objectiveId: 'o1',
          email: 'nouveau@apex.test',
          right: 'read',
          createdAt: expect.any(Date),
        },
      ]);
    });

    it("une invitation refusée : un événement dit la demande, la personne, l'objectif, le code du refus et son étape", async () => {
      const { events, invite } = createWorkflowHarness();

      const outcome = await invite({
        objectiveId: 'o1',
        email: 'carol@apex.test',
        right: 'write',
        ownerId: 'alice',
      });

      expect(outcome).toEqual({
        id: 'event-1',
        type: 'collaboration-invitation.invitation.failed',
        payload: {
          requestId: 'request-1',
          userId: 'alice',
          objectiveId: 'o1',
          code: 'ALREADY_COLLABORATOR',
          step: 'CheckingInvitee',
          message: 'This address already collaborates on objective o1',
        },
      });
      expect(events).toEqual([outcome]);
    });

    it("ne sort rien d'autre du contexte de la machine : ni l'adresse invitée, ni l'e-mail rédigé", async () => {
      const { events, emailSender, invite } = createWorkflowHarness();

      await invite({ objectiveId: 'o1', email: 'nouveau@apex.test', right: 'read', ownerId: 'alice' });
      await invite({ objectiveId: 'o1', email: 'nouveau@apex.test', right: 'read', ownerId: 'alice' });

      expect(events.map((event) => event.type)).toEqual([SUCCEEDED, FAILED]);
      const published = JSON.stringify(events);
      expect(published).not.toContain('nouveau@apex.test');
      expect(published).not.toContain(emailSender.outbox[0].subject);
      expect(published).not.toContain('Alice Martin');
    });

    it("n'est publiée qu'une fois l'état final sauvegardé : qui apprend l'issue peut la relire", async () => {
      const { eventPublisher, workflowStates, invite } = createWorkflowHarness();
      const storedWhenPublished: unknown[] = [];
      const publish = eventPublisher.publish.bind(eventPublisher);
      vi.spyOn(eventPublisher, 'publish').mockImplementation(async (event) => {
        storedWhenPublished.push((await workflowStates.findById('request-1'))?.value);
        return publish(event);
      });

      await invite({ objectiveId: 'o1', email: 'bob@apex.test', right: 'read', ownerId: 'alice' });

      expect(storedWhenPublished).toEqual(['Invited']);
    });

    it("une panne de la publication n'atteint pas l'invitation : elle est faite, et sa trace gardée", async () => {
      const { workflow, db, eventPublisher, workflowStates, request } = createWorkflowHarness();
      const failure = new Error('bus injoignable');
      vi.spyOn(eventPublisher, 'publish').mockRejectedValue(failure);

      await request({ objectiveId: 'o1', email: 'bob@apex.test', right: 'read', ownerId: 'alice' });
      await vi.waitFor(() => expect(workflow.activeInstanceCount).toBe(0));

      expect(db.invitationsOf('o1')).toHaveLength(1);
      await expect(workflowStates.findById('request-1')).resolves.toMatchObject({ value: 'Invited' });
      expect(silentLogger.errors).toEqual([failure]);
    });
  });

  it("invite avec le droit d'écriture, et autant de personnes qu'elle veut", async () => {
    const { db, invite } = createWorkflowHarness();

    for (const name of ['un', 'deux', 'trois', 'quatre', 'cinq']) {
      const outcome = await invite({
        objectiveId: 'o1',
        email: `${name}@apex.test`,
        right: 'write',
        ownerId: 'alice',
      });
      expect(outcome.type).toBe(SUCCEEDED);
    }

    expect(db.invitationsOf('o1').map(({ email, right }) => [email, right])).toEqual([
      ['un@apex.test', 'write'],
      ['deux@apex.test', 'write'],
      ['trois@apex.test', 'write'],
      ['quatre@apex.test', 'write'],
      ['cinq@apex.test', 'write'],
    ]);
  });

  it("n'invite personne tant que l'invité n'a pas accepté : aucune collaboration ne naît de l'invitation", async () => {
    const { db, invite } = createWorkflowHarness();

    await invite({ objectiveId: 'o1', email: 'bob@apex.test', right: 'write', ownerId: 'alice' });

    expect(db.collaborationsOf('o1').map((collaboration) => collaboration.collaboratorId)).toEqual(['carol']);
  });

  describe('les refus', () => {
    it("ne trouve pas l'objectif d'une autre personne, ni un objectif inconnu, ni un pas (OBJECTIVE_NOT_FOUND)", async () => {
      const { db, invite, emailSender } = createWorkflowHarness();

      for (const objectiveId of ['m1', 'inconnu', 't1']) {
        const outcome = await invite({
          objectiveId,
          email: 'nouveau@apex.test',
          right: 'read',
          ownerId: 'alice',
        });
        expect(outcome).toMatchObject({
          type: FAILED,
          payload: { objectiveId, code: 'OBJECTIVE_NOT_FOUND', step: 'FindingObjective' },
        });
      }

      expect(db.allInvitations()).toEqual([]);
      expect(emailSender.outbox).toEqual([]);
    });

    it("refuse l'objectif d'un autre avant toute autre étape : ni compte cherché, ni e-mail rédigé, même pour sa propre adresse", async () => {
      const { deps, invite, emailComposer } = createWorkflowHarness();
      const lookup = vi.spyOn(deps.accounts, 'findIdByEmail');
      const compose = vi.spyOn(emailComposer, 'compose');

      for (const email of ['nouveau@apex.test', 'alice@apex.test']) {
        const outcome = await invite({ objectiveId: 'm1', email, right: 'read', ownerId: 'alice' });
        expect(outcome).toMatchObject({ type: FAILED, payload: { code: 'OBJECTIVE_NOT_FOUND' } });
      }

      expect(lookup).not.toHaveBeenCalled();
      expect(compose).not.toHaveBeenCalled();
    });

    it("un collaborateur n'invite pas sur l'objectif qu'on partage avec lui : il lui est introuvable (OBJECTIVE_NOT_FOUND)", async () => {
      const { db, invite } = createWorkflowHarness();

      const outcome = await invite({
        objectiveId: 'o1',
        email: 'nouveau@apex.test',
        right: 'read',
        ownerId: 'carol',
      });

      // L'issue parle à la personne qui a demandé, pas à la propriétaire de l'objectif.
      expect(outcome).toMatchObject({
        type: FAILED,
        payload: { userId: 'carol', objectiveId: 'o1', code: 'OBJECTIVE_NOT_FOUND' },
      });
      expect(db.allInvitations()).toEqual([]);
    });

    it("n'invite pas sur une étape : un objectif se partage avec tout son arbre (NOT_A_MAIN_OBJECTIVE)", async () => {
      const { db, invite } = createWorkflowHarness();

      const outcome = await invite({
        objectiveId: 's1',
        email: 'nouveau@apex.test',
        right: 'read',
        ownerId: 'alice',
      });

      expect(outcome).toMatchObject({
        type: FAILED,
        payload: { code: 'NOT_A_MAIN_OBJECTIVE', step: 'FindingObjective' },
      });
      expect(db.allInvitations()).toEqual([]);
    });

    it("n'enregistre rien si l'objectif est effacé pendant l'invitation : il est introuvable (OBJECTIVE_NOT_FOUND)", async () => {
      const { db, objectives, invite, emailComposer, emailSender } = createWorkflowHarness();
      // L'objectif disparaît pendant la rédaction de l'e-mail, entre la première étape et l'enregistrement.
      const compose = emailComposer.compose.bind(emailComposer);
      vi.spyOn(emailComposer, 'compose').mockImplementation(async (content) => {
        objectives.db.deleteObjective('o1');
        return compose(content);
      });

      const outcome = await invite({
        objectiveId: 'o1',
        email: 'nouveau@apex.test',
        right: 'read',
        ownerId: 'alice',
      });

      expect(outcome).toMatchObject({
        type: FAILED,
        payload: { code: 'OBJECTIVE_NOT_FOUND', step: 'RecordingInvitation' },
      });
      expect(db.allInvitations()).toEqual([]);
      expect(emailSender.outbox).toEqual([]);
    });

    it("n'invite pas sa propre adresse (CANNOT_INVITE_YOURSELF)", async () => {
      const { db, invite } = createWorkflowHarness();

      const outcome = await invite({
        objectiveId: 'o1',
        email: 'alice@apex.test',
        right: 'write',
        ownerId: 'alice',
      });

      expect(outcome).toMatchObject({ type: FAILED, payload: { code: 'CANNOT_INVITE_YOURSELF' } });
      expect(db.allInvitations()).toEqual([]);
    });

    it("n'invite pas deux fois la même adresse sur le même objectif (ALREADY_INVITED)", async () => {
      const { db, invite, emailSender } = createWorkflowHarness();
      await invite({
        objectiveId: 'o1',
        email: 'nouveau@apex.test',
        right: 'read',
        ownerId: 'alice',
      });

      const again = await invite({
        objectiveId: 'o1',
        email: 'nouveau@apex.test',
        right: 'write',
        ownerId: 'alice',
      });

      expect(again).toMatchObject({
        type: FAILED,
        payload: { requestId: 'request-2', code: 'ALREADY_INVITED', step: 'CheckingInvitee' },
      });
      // La première invitation reste telle quelle, et l'invité n'a reçu qu'un e-mail.
      expect(db.invitationsOf('o1')).toMatchObject([{ id: 'invitation-1', right: 'read' }]);
      expect(emailSender.outbox).toHaveLength(1);
    });

    it("n'invite pas l'adresse d'un collaborateur de l'objectif (ALREADY_COLLABORATOR)", async () => {
      const { db, invite } = createWorkflowHarness();

      const outcome = await invite({
        objectiveId: 'o1',
        email: 'carol@apex.test',
        right: 'write',
        ownerId: 'alice',
      });

      expect(outcome).toMatchObject({ type: FAILED, payload: { code: 'ALREADY_COLLABORATOR' } });
      expect(db.allInvitations()).toEqual([]);
    });

    it("refuse dans l'ordre : l'objectif d'un autre avant l'étape, l'étape avant sa propre adresse", async () => {
      const { invite } = createWorkflowHarness();

      // Mallory vise une étape d'Alice : elle n'apprend pas que c'est une étape.
      expect(
        await invite({
          objectiveId: 's1',
          email: 'nouveau@apex.test',
          right: 'read',
          ownerId: 'mallory',
        }),
      ).toMatchObject({ type: FAILED, payload: { code: 'OBJECTIVE_NOT_FOUND' } });

      expect(
        await invite({
          objectiveId: 's1',
          email: 'alice@apex.test',
          right: 'read',
          ownerId: 'alice',
        }),
      ).toMatchObject({ type: FAILED, payload: { code: 'NOT_A_MAIN_OBJECTIVE' } });
    });

    it('refuse sa propre adresse et une adresse déjà invitée avant de chercher son compte, et un collaborateur avant de rédiger', async () => {
      const { deps, invite, emailComposer } = createWorkflowHarness();
      await invite({ objectiveId: 'o1', email: 'nouveau@apex.test', right: 'read', ownerId: 'alice' });
      const lookup = vi.spyOn(deps.accounts, 'findIdByEmail');
      const compose = vi.spyOn(emailComposer, 'compose');

      for (const email of ['alice@apex.test', 'nouveau@apex.test']) {
        expect(await invite({ objectiveId: 'o1', email, right: 'read', ownerId: 'alice' })).toMatchObject({
          type: FAILED,
        });
      }
      expect(lookup).not.toHaveBeenCalled();

      expect(
        await invite({ objectiveId: 'o1', email: 'carol@apex.test', right: 'read', ownerId: 'alice' }),
      ).toMatchObject({ type: FAILED, payload: { code: 'ALREADY_COLLABORATOR' } });
      expect(compose).not.toHaveBeenCalled();
    });

    it("ne prend pour un refus que ceux qu'elle nomme : une autre erreur est une panne, quel que soit son code (UNKNOWN_ERROR)", async () => {
      const { deps, db, invite } = createWorkflowHarness();
      // Une erreur de la base, avec son propre code : ce n'est pas un refus de l'invitation.
      vi.spyOn(deps.collaborations, 'insertInvitation').mockRejectedValue(
        Object.assign(new Error('duplicate key value violates unique constraint'), { code: '23505' }),
      );

      const outcome = await invite({
        objectiveId: 'o1',
        email: 'bob@apex.test',
        right: 'read',
        ownerId: 'alice',
      });

      expect(outcome).toMatchObject({
        type: FAILED,
        payload: {
          code: 'UNKNOWN_ERROR',
          step: 'RecordingInvitation',
          message: 'duplicate key value violates unique constraint',
        },
      });
      expect(db.allInvitations()).toEqual([]);
    });
  });

  describe("l'adresse, comparée sans la casse ni les espaces autour", () => {
    it("enregistre l'adresse en minuscules", async () => {
      const { db, invite } = createWorkflowHarness();

      const outcome = await invite({
        objectiveId: 'o1',
        email: '  Nouveau@Apex.TEST ',
        right: 'read',
        ownerId: 'alice',
      });

      expect(outcome.type).toBe(SUCCEEDED);
      expect(db.invitationsOf('o1')).toMatchObject([{ email: 'nouveau@apex.test' }]);
    });

    it("reconnaît sa propre adresse, une adresse déjà invitée et celle d'un collaborateur, écrites autrement", async () => {
      const { invite } = createWorkflowHarness();
      await invite({
        objectiveId: 'o1',
        email: 'nouveau@apex.test',
        right: 'read',
        ownerId: 'alice',
      });

      const expectations = [
        [' ALICE@Apex.Test', 'CANNOT_INVITE_YOURSELF'],
        ['NOUVEAU@apex.test  ', 'ALREADY_INVITED'],
        ['Carol@APEX.test', 'ALREADY_COLLABORATOR'],
      ] as const;

      for (const [email, code] of expectations) {
        const outcome = await invite({ objectiveId: 'o1', email, right: 'read', ownerId: 'alice' });
        expect(outcome).toMatchObject({ type: FAILED, payload: { code } });
      }
    });
  });

  describe("l'e-mail", () => {
    it("part quand aucun compte n'a l'adresse, rédigé d'après qui invite et sur quel objectif", async () => {
      const { invite, emailComposer, emailSender } = createWorkflowHarness();

      await invite({
        objectiveId: 'o1',
        email: 'Nouveau@apex.test',
        right: 'read',
        ownerId: 'alice',
      });

      const composed = await emailComposer.compose({
        invitedBy: { name: 'Alice Martin', email: 'alice@apex.test' },
        objectiveTitle: 'Courir un marathon',
      });
      expect(emailSender.outbox).toEqual([{ to: 'nouveau@apex.test', ...composed }]);
    });

    it("est rédigé avant que l'invitation soit enregistrée, et envoyé après", async () => {
      const { deps, invite, emailComposer, emailSender } = createWorkflowHarness();
      const steps = [
        ['envoyer', vi.spyOn(emailSender, 'send')],
        ['enregistrer', vi.spyOn(deps.collaborations, 'insertInvitation')],
        ['rédiger', vi.spyOn(emailComposer, 'compose')],
      ] as const;

      await invite({ objectiveId: 'o1', email: 'nouveau@apex.test', right: 'read', ownerId: 'alice' });

      for (const [, spy] of steps) expect(spy).toHaveBeenCalledTimes(1);
      const order = [...steps]
        .sort(([, a], [, b]) => a.mock.invocationCallOrder[0] - b.mock.invocationCallOrder[0])
        .map(([name]) => name);
      expect(order).toEqual(['rédiger', 'enregistrer', 'envoyer']);
    });

    it("n'enregistre rien si l'e-mail ne peut pas être rédigé (modèle introuvable ou mal saisi) : une panne", async () => {
      const { db, invite, emailComposer, emailSender } = createWorkflowHarness();
      emailComposer.failure = new Error('Missing e-mail template');

      const outcome = await invite({
        objectiveId: 'o1',
        email: 'nouveau@apex.test',
        right: 'read',
        ownerId: 'alice',
      });

      expect(outcome).toMatchObject({
        type: FAILED,
        payload: { code: 'UNKNOWN_ERROR', step: 'WritingEmail', message: 'Missing e-mail template' },
      });
      expect(db.allInvitations()).toEqual([]);
      expect(emailSender.outbox).toEqual([]);
    });

    it('ne rédige rien pour un compte : un modèle en panne ne gêne pas son invitation', async () => {
      const { db, invite, emailComposer } = createWorkflowHarness();
      emailComposer.failure = new Error('Missing e-mail template');

      const outcome = await invite({
        objectiveId: 'o1',
        email: 'bob@apex.test',
        right: 'read',
        ownerId: 'alice',
      });

      expect(outcome.type).toBe(SUCCEEDED);
      expect(db.invitationsOf('o1')).toHaveLength(1);
    });

    it("ne part pas quand un compte a l'adresse : il verra l'invitation dans l'application", async () => {
      const { db, invite, emailSender } = createWorkflowHarness();

      const outcome = await invite({
        objectiveId: 'o1',
        email: 'bob@apex.test',
        right: 'write',
        ownerId: 'alice',
      });

      expect(outcome.type).toBe(SUCCEEDED);
      expect(db.invitationsOf('o1')).toMatchObject([{ email: 'bob@apex.test', right: 'write' }]);
      expect(emailSender.outbox).toEqual([]);
    });

    it("dit la même issue que l'adresse ait un compte ou non : rien n'y révèle qui est inscrit", async () => {
      const { invite } = createWorkflowHarness();

      const withAccount = await invite({
        objectiveId: 'o1',
        email: 'bob@apex.test',
        right: 'read',
        ownerId: 'alice',
      });
      const withoutAccount = await invite({
        objectiveId: 'o1',
        email: 'nouveau@apex.test',
        right: 'read',
        ownerId: 'alice',
      });

      expect(withAccount).toEqual({
        id: 'event-1',
        type: SUCCEEDED,
        payload: { requestId: 'request-1', userId: 'alice', objectiveId: 'o1', invitationId: 'invitation-1' },
      });
      expect(withoutAccount).toEqual({
        id: 'event-2',
        type: SUCCEEDED,
        payload: { requestId: 'request-2', userId: 'alice', objectiveId: 'o1', invitationId: 'invitation-2' },
      });
    });

    it("s'il ne part pas, l'invitation échoue et elle est défaite : le propriétaire peut recommencer", async () => {
      const { db, invite, emailSender } = createWorkflowHarness();
      emailSender.failure = new Error("Le service d'e-mail est en panne");

      const failed = await invite({
        objectiveId: 'o1',
        email: 'nouveau@apex.test',
        right: 'read',
        ownerId: 'alice',
      });

      // Le code seul : la panne du service d'e-mail n'est pas dans l'issue.
      expect(failed.payload).toEqual({
        requestId: 'request-1',
        userId: 'alice',
        objectiveId: 'o1',
        code: 'FAIL_TO_SEND_INVITATION',
        step: 'SendingEmail',
        message: 'Failed to send the invitation e-mail: the invitation was not created',
      });
      expect(db.allInvitations()).toEqual([]);

      emailSender.failure = null;
      const retried = await invite({
        objectiveId: 'o1',
        email: 'nouveau@apex.test',
        right: 'read',
        ownerId: 'alice',
      });

      expect(retried.type).toBe(SUCCEEDED);
      expect(db.invitationsOf('o1')).toHaveLength(1);
      expect(emailSender.outbox).toHaveLength(1);
    });

    it("si l'invitation ne peut pas être défaite, c'est cette panne que l'issue dit, et l'invitation reste", async () => {
      const { deps, db, invite, emailSender } = createWorkflowHarness();
      emailSender.failure = new Error("Le service d'e-mail est en panne");
      vi.spyOn(deps.collaborations, 'deleteInvitation').mockRejectedValue(new Error('Base injoignable'));

      const outcome = await invite({
        objectiveId: 'o1',
        email: 'nouveau@apex.test',
        right: 'read',
        ownerId: 'alice',
      });

      expect(outcome).toMatchObject({
        type: FAILED,
        payload: { code: 'UNKNOWN_ERROR', step: 'WithdrawingInvitation', message: 'Base injoignable' },
      });
      expect(db.invitationsOf('o1')).toMatchObject([{ email: 'nouveau@apex.test' }]);
    });

    it("une panne du service d'e-mail ne gêne pas l'invitation d'un compte, qui n'en reçoit pas", async () => {
      const { db, invite, emailSender } = createWorkflowHarness();
      emailSender.failure = new Error("Le service d'e-mail est en panne");

      const outcome = await invite({
        objectiveId: 'o1',
        email: 'bob@apex.test',
        right: 'read',
        ownerId: 'alice',
      });

      expect(outcome.type).toBe(SUCCEEDED);
      expect(db.invitationsOf('o1')).toHaveLength(1);
    });
  });

  describe('inviter de nouveau', () => {
    it('le propriétaire réinvite une adresse après un refus, puis après une annulation', async () => {
      const { db, invite, collaboration } = createWorkflowHarness();
      seedInvitation(db, { id: 'i-bob', objectiveId: 'o1', email: 'bob@apex.test', right: 'write' });
      const decline = new DeclineInvitationUsecase(collaboration.repository);
      const cancel = new CancelInvitationUsecase(collaboration.repository);

      await decline.execute({ invitationId: 'i-bob', inviteeId: 'bob', inviteeEmail: 'bob@apex.test' });
      const afterDecline = await invite({
        objectiveId: 'o1',
        email: 'bob@apex.test',
        right: 'read',
        ownerId: 'alice',
      });
      expect(afterDecline).toMatchObject({ type: SUCCEEDED, payload: { invitationId: 'invitation-1' } });
      expect(db.invitationsOf('o1')).toMatchObject([{ id: 'invitation-1', right: 'read' }]);

      await cancel.execute({ objectiveId: 'o1', invitationId: 'invitation-1', ownerId: 'alice' });
      const afterCancel = await invite({
        objectiveId: 'o1',
        email: 'bob@apex.test',
        right: 'write',
        ownerId: 'alice',
      });
      expect(afterCancel).toMatchObject({ type: SUCCEEDED, payload: { invitationId: 'invitation-2' } });

      expect(
        db.invitationsOf('o1').filter((invitation) => invitation.email === 'bob@apex.test'),
      ).toMatchObject([{ id: 'invitation-2', right: 'write' }]);
    });
  });

  describe('une instance par demande', () => {
    it('une invitation terminée quitte la mémoire et laisse sa trace : son état final, son contexte, son issue', async () => {
      const { workflow, workflowStates, invite, emailSender } = createWorkflowHarness();

      // Invitée, refusée, puis défaite faute d'e-mail.
      await invite({ objectiveId: 'o1', email: 'bob@apex.test', right: 'read', ownerId: 'alice' });
      await invite({ objectiveId: 'o1', email: 'alice@apex.test', right: 'read', ownerId: 'alice' });
      emailSender.failure = new Error("Le service d'e-mail est en panne");
      await invite({ objectiveId: 'o1', email: 'nouveau@apex.test', right: 'read', ownerId: 'alice' });

      expect(workflow.activeInstanceCount).toBe(0);
      await expect(workflowStates.findById('request-1')).resolves.toMatchObject({
        id: 'request-1',
        value: 'Invited',
        context: {
          objectiveId: 'o1',
          ownerId: 'alice',
          invitation: { id: 'invitation-1', email: 'bob@apex.test', right: 'read' },
          failure: null,
        },
        persistedSnapshot: { status: 'done' },
      });
      await expect(workflowStates.findById('request-2')).resolves.toMatchObject({
        value: 'NotInvited',
        context: {
          invitation: null,
          failure: {
            code: 'CANNOT_INVITE_YOURSELF',
            step: 'CheckingInvitee',
            message: 'The owner of an objective cannot be invited to it',
          },
        },
        persistedSnapshot: { status: 'done' },
      });
      await expect(workflowStates.findById('request-3')).resolves.toMatchObject({
        value: 'NotInvited',
        context: { failure: { code: 'FAIL_TO_SEND_INVITATION', step: 'SendingEmail' } },
        persistedSnapshot: { status: 'done' },
      });
      expect(silentLogger.errors).toEqual([]);
    });

    it("la clé d'une demande terminée ne sert pas deux fois : rien n'est relancé, sa trace n'est pas écrasée", async () => {
      const { workflow, restart, deps, db, events, workflowStates, invite, request } =
        createWorkflowHarness();
      await invite({ objectiveId: 'o1', email: 'bob@apex.test', right: 'read', ownerId: 'alice' });
      const insert = vi.spyOn(deps.collaborations, 'insertInvitation');
      const reading = vi.spyOn(deps.objectives, 'findById');

      // La même clé, redemandée dans ce processus puis après un redémarrage.
      deps.newRequestId = () => 'request-1';
      for (const host of [workflow, restart()]) {
        const again = await host.invite({
          objectiveId: 'o1',
          email: 'nouveau@apex.test',
          right: 'write',
          ownerId: 'alice',
          invitedBy: { name: 'Alice Martin', email: 'alice@apex.test' },
        });

        expect(again).toMatchObject({
          success: false,
          error: {
            code: 'UNKNOWN_ERROR',
            message: expect.stringContaining(
              'the instance request-1 has finished and is never started again',
            ),
          },
        });
        expect(host.activeInstanceCount).toBe(0);
      }

      expect(reading).not.toHaveBeenCalled();
      expect(insert).not.toHaveBeenCalled();
      expect(events).toHaveLength(1);
      expect(db.invitationsOf('o1').map((invitation) => invitation.email)).toEqual(['bob@apex.test']);
      await expect(workflowStates.findById('request-1')).resolves.toMatchObject({
        value: 'Invited',
        context: { inviteeEmail: 'bob@apex.test' },
      });
      // Une nouvelle demande est une nouvelle instance, sous sa propre clé.
      deps.newRequestId = () => 'request-2';
      await expect(
        request({ objectiveId: 'o1', email: 'nouveau@apex.test', right: 'write', ownerId: 'alice' }),
      ).resolves.toEqual({ success: true, data: { requestId: 'request-2' } });
    });

    it("deux invitations de la même adresse en même temps : une seule est enregistrée, l'autre est refusée", async () => {
      const { db, invite, emailSender } = createWorkflowHarness();
      const input = { objectiveId: 'o1', email: 'nouveau@apex.test', ownerId: 'alice' } as const;

      const outcomes = await Promise.all([
        invite({ ...input, right: 'read' }),
        invite({ ...input, right: 'write' }),
      ]);

      expect(outcomes.filter((outcome) => outcome.type === SUCCEEDED)).toHaveLength(1);
      expect(outcomes.filter((outcome) => outcome.type === FAILED)).toMatchObject([
        { payload: { code: 'ALREADY_INVITED' } },
      ]);
      expect(db.invitationsOf('o1')).toHaveLength(1);
      expect(emailSender.outbox).toHaveLength(1);
    });

    it("à l'arrêt du serveur, une invitation en cours s'arrête là : aucune issue n'est publiée, et son état stocké n'est pas final", async () => {
      const { workflow, db, events, workflowStates, request, emailSender } = createWorkflowHarness();
      // Un service d'e-mail qui ne répond pas.
      let sending = false;
      vi.spyOn(emailSender, 'send').mockImplementation(() => {
        sending = true;
        return new Promise<void>(() => undefined);
      });

      await request({
        objectiveId: 'o1',
        email: 'nouveau@apex.test',
        right: 'read',
        ownerId: 'alice',
      });
      await vi.waitFor(() => expect(sending).toBe(true));
      await workflow.shutdown();

      expect(workflow.activeInstanceCount).toBe(0);
      expect(events).toEqual([]);
      // Sa trace dit où elle s'est arrêtée ; l'invitation, déjà enregistrée, reste en attente.
      await expect(workflowStates.findById('request-1')).resolves.toMatchObject({
        value: 'SendingEmail',
        persistedSnapshot: { status: 'active' },
      });
      expect(db.invitationsOf('o1')).toHaveLength(1);
    });
  });
});

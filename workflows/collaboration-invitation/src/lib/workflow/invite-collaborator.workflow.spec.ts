import { CancelInvitationUsecase, DeclineInvitationUsecase } from '@org/collaboration';
import { seedInvitation } from '@org/collaboration/testing';
import { createWorkflowHarness, silentLogger } from '../testing/workflow.harness';

describe('InviteCollaboratorWorkflow : inviter un collaborateur', () => {
  beforeEach(() => {
    silentLogger.errors.length = 0;
  });

  it("invite une adresse avec le droit de lecture : l'invitation est enregistrée et rendue entière", async () => {
    const { db, invite } = createWorkflowHarness();

    const result = await invite({
      objectiveId: 'o1',
      email: 'nouveau@apex.test',
      right: 'read',
      ownerId: 'alice',
    });

    expect(result).toEqual({
      success: true,
      data: {
        id: 'invitation-1',
        objectiveId: 'o1',
        email: 'nouveau@apex.test',
        right: 'read',
        createdAt: expect.any(Date),
      },
    });
    expect(db.invitationsOf('o1')).toMatchObject([
      {
        id: 'invitation-1',
        objectiveId: 'o1',
        email: 'nouveau@apex.test',
        right: 'read',
        createdAt: expect.any(Date),
      },
    ]);
    // La date rendue est celle de l'enregistrement.
    expect(result.success && result.data.createdAt).toEqual(db.invitationsOf('o1')[0].createdAt);
  });

  it("invite avec le droit d'écriture, et autant de personnes qu'elle veut", async () => {
    const { db, invite } = createWorkflowHarness();

    for (const name of ['un', 'deux', 'trois', 'quatre', 'cinq']) {
      const result = await invite({
        objectiveId: 'o1',
        email: `${name}@apex.test`,
        right: 'write',
        ownerId: 'alice',
      });
      expect(result).toMatchObject({ success: true, data: { right: 'write' } });
    }

    expect(db.invitationsOf('o1').map((invitation) => invitation.email)).toEqual([
      'un@apex.test',
      'deux@apex.test',
      'trois@apex.test',
      'quatre@apex.test',
      'cinq@apex.test',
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
        const result = await invite({
          objectiveId,
          email: 'nouveau@apex.test',
          right: 'read',
          ownerId: 'alice',
        });
        expect(result).toMatchObject({ success: false, error: { code: 'OBJECTIVE_NOT_FOUND' } });
      }

      expect(db.allInvitations()).toEqual([]);
      expect(emailSender.outbox).toEqual([]);
    });

    it("refuse l'objectif d'un autre avant toute autre étape : ni compte cherché, ni e-mail rédigé, même pour sa propre adresse", async () => {
      const { deps, invite, emailComposer } = createWorkflowHarness();
      const lookup = vi.spyOn(deps.accounts, 'findIdByEmail');
      const compose = vi.spyOn(emailComposer, 'compose');

      for (const email of ['nouveau@apex.test', 'alice@apex.test']) {
        const result = await invite({ objectiveId: 'm1', email, right: 'read', ownerId: 'alice' });
        expect(result).toMatchObject({ success: false, error: { code: 'OBJECTIVE_NOT_FOUND' } });
      }

      expect(lookup).not.toHaveBeenCalled();
      expect(compose).not.toHaveBeenCalled();
    });

    it("un collaborateur n'invite pas sur l'objectif qu'on partage avec lui : il lui est introuvable (OBJECTIVE_NOT_FOUND)", async () => {
      const { db, invite } = createWorkflowHarness();

      const result = await invite({
        objectiveId: 'o1',
        email: 'nouveau@apex.test',
        right: 'read',
        ownerId: 'carol',
      });

      expect(result).toMatchObject({ success: false, error: { code: 'OBJECTIVE_NOT_FOUND' } });
      expect(db.allInvitations()).toEqual([]);
    });

    it("n'invite pas sur une étape : un objectif se partage avec tout son arbre (NOT_A_MAIN_OBJECTIVE)", async () => {
      const { db, invite } = createWorkflowHarness();

      const result = await invite({
        objectiveId: 's1',
        email: 'nouveau@apex.test',
        right: 'read',
        ownerId: 'alice',
      });

      expect(result).toMatchObject({ success: false, error: { code: 'NOT_A_MAIN_OBJECTIVE' } });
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

      const result = await invite({
        objectiveId: 'o1',
        email: 'nouveau@apex.test',
        right: 'read',
        ownerId: 'alice',
      });

      expect(result).toMatchObject({ success: false, error: { code: 'OBJECTIVE_NOT_FOUND' } });
      expect(db.allInvitations()).toEqual([]);
      expect(emailSender.outbox).toEqual([]);
    });

    it("n'invite pas sa propre adresse (CANNOT_INVITE_YOURSELF)", async () => {
      const { db, invite } = createWorkflowHarness();

      const result = await invite({
        objectiveId: 'o1',
        email: 'alice@apex.test',
        right: 'write',
        ownerId: 'alice',
      });

      expect(result).toMatchObject({ success: false, error: { code: 'CANNOT_INVITE_YOURSELF' } });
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

      expect(again).toMatchObject({ success: false, error: { code: 'ALREADY_INVITED' } });
      // La première invitation reste telle quelle, et l'invité n'a reçu qu'un e-mail.
      expect(db.invitationsOf('o1')).toMatchObject([{ id: 'invitation-1', right: 'read' }]);
      expect(emailSender.outbox).toHaveLength(1);
    });

    it("n'invite pas l'adresse d'un collaborateur de l'objectif (ALREADY_COLLABORATOR)", async () => {
      const { db, invite } = createWorkflowHarness();

      const result = await invite({
        objectiveId: 'o1',
        email: 'carol@apex.test',
        right: 'write',
        ownerId: 'alice',
      });

      expect(result).toMatchObject({ success: false, error: { code: 'ALREADY_COLLABORATOR' } });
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
      ).toMatchObject({ success: false, error: { code: 'OBJECTIVE_NOT_FOUND' } });

      expect(
        await invite({
          objectiveId: 's1',
          email: 'alice@apex.test',
          right: 'read',
          ownerId: 'alice',
        }),
      ).toMatchObject({ success: false, error: { code: 'NOT_A_MAIN_OBJECTIVE' } });
    });

    it('refuse sa propre adresse et une adresse déjà invitée avant de chercher son compte, et un collaborateur avant de rédiger', async () => {
      const { deps, invite, emailComposer } = createWorkflowHarness();
      await invite({ objectiveId: 'o1', email: 'nouveau@apex.test', right: 'read', ownerId: 'alice' });
      const lookup = vi.spyOn(deps.accounts, 'findIdByEmail');
      const compose = vi.spyOn(emailComposer, 'compose');

      for (const email of ['alice@apex.test', 'nouveau@apex.test']) {
        expect(await invite({ objectiveId: 'o1', email, right: 'read', ownerId: 'alice' })).toMatchObject({
          success: false,
        });
      }
      expect(lookup).not.toHaveBeenCalled();

      expect(
        await invite({ objectiveId: 'o1', email: 'carol@apex.test', right: 'read', ownerId: 'alice' }),
      ).toMatchObject({ success: false, error: { code: 'ALREADY_COLLABORATOR' } });
      expect(compose).not.toHaveBeenCalled();
    });
  });

  describe("l'adresse, comparée sans la casse ni les espaces autour", () => {
    it("enregistre l'adresse en minuscules", async () => {
      const { db, invite } = createWorkflowHarness();

      const result = await invite({
        objectiveId: 'o1',
        email: '  Nouveau@Apex.TEST ',
        right: 'read',
        ownerId: 'alice',
      });

      expect(result).toMatchObject({ success: true, data: { email: 'nouveau@apex.test' } });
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
        const result = await invite({ objectiveId: 'o1', email, right: 'read', ownerId: 'alice' });
        expect(result).toMatchObject({ success: false, error: { code } });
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

    it("n'enregistre rien si l'e-mail ne peut pas être rédigé (modèle introuvable ou mal saisi)", async () => {
      const { db, invite, emailComposer, emailSender } = createWorkflowHarness();
      emailComposer.failure = new Error('Missing e-mail template');

      const result = await invite({
        objectiveId: 'o1',
        email: 'nouveau@apex.test',
        right: 'read',
        ownerId: 'alice',
      });

      expect(result).toEqual({
        success: false,
        error: { code: 'UNKNOWN_ERROR', message: 'Missing e-mail template', metadata: undefined },
      });
      expect(db.allInvitations()).toEqual([]);
      expect(emailSender.outbox).toEqual([]);
    });

    it('ne rédige rien pour un compte : un modèle en panne ne gêne pas son invitation', async () => {
      const { db, invite, emailComposer } = createWorkflowHarness();
      emailComposer.failure = new Error('Missing e-mail template');

      const result = await invite({
        objectiveId: 'o1',
        email: 'bob@apex.test',
        right: 'read',
        ownerId: 'alice',
      });

      expect(result).toMatchObject({ success: true });
      expect(db.invitationsOf('o1')).toHaveLength(1);
    });

    it("ne part pas quand un compte a l'adresse : il verra l'invitation dans l'application", async () => {
      const { db, invite, emailSender } = createWorkflowHarness();

      const result = await invite({
        objectiveId: 'o1',
        email: 'bob@apex.test',
        right: 'write',
        ownerId: 'alice',
      });

      expect(result).toMatchObject({ success: true });
      expect(db.invitationsOf('o1')).toMatchObject([{ email: 'bob@apex.test', right: 'write' }]);
      expect(emailSender.outbox).toEqual([]);
    });

    it("rend la même réponse que l'adresse ait un compte ou non", async () => {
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
        success: true,
        data: {
          id: 'invitation-1',
          objectiveId: 'o1',
          email: 'bob@apex.test',
          right: 'read',
          createdAt: expect.any(Date),
        },
      });
      expect(withoutAccount).toEqual({
        success: true,
        data: {
          id: 'invitation-2',
          objectiveId: 'o1',
          email: 'nouveau@apex.test',
          right: 'read',
          createdAt: expect.any(Date),
        },
      });
    });

    it("s'il ne part pas, le geste échoue et l'invitation est défaite : le propriétaire peut recommencer", async () => {
      const { db, invite, emailSender } = createWorkflowHarness();
      emailSender.failure = new Error("Le service d'e-mail est en panne");

      const failed = await invite({
        objectiveId: 'o1',
        email: 'nouveau@apex.test',
        right: 'read',
        ownerId: 'alice',
      });

      // Le code seul : la panne du service d'e-mail ne sort pas du serveur.
      expect(failed).toEqual({
        success: false,
        error: {
          code: 'FAIL_TO_SEND_INVITATION',
          message: 'Failed to send the invitation e-mail: the invitation was not created',
          metadata: undefined,
        },
      });
      expect(db.allInvitations()).toEqual([]);

      emailSender.failure = null;
      const retried = await invite({
        objectiveId: 'o1',
        email: 'nouveau@apex.test',
        right: 'read',
        ownerId: 'alice',
      });

      expect(retried).toMatchObject({ success: true, data: { email: 'nouveau@apex.test' } });
      expect(db.invitationsOf('o1')).toHaveLength(1);
      expect(emailSender.outbox).toHaveLength(1);
    });

    it("si l'invitation ne peut pas être défaite, c'est cette panne que le geste rend, et l'invitation reste", async () => {
      const { deps, db, invite, emailSender } = createWorkflowHarness();
      emailSender.failure = new Error("Le service d'e-mail est en panne");
      vi.spyOn(deps.collaborations, 'deleteInvitation').mockRejectedValue(new Error('Base injoignable'));

      const result = await invite({
        objectiveId: 'o1',
        email: 'nouveau@apex.test',
        right: 'read',
        ownerId: 'alice',
      });

      expect(result).toMatchObject({
        success: false,
        error: { code: 'UNKNOWN_ERROR', message: 'Base injoignable' },
      });
      expect(db.invitationsOf('o1')).toMatchObject([{ email: 'nouveau@apex.test' }]);
    });

    it("une panne du service d'e-mail ne gêne pas l'invitation d'un compte, qui n'en reçoit pas", async () => {
      const { db, invite, emailSender } = createWorkflowHarness();
      emailSender.failure = new Error("Le service d'e-mail est en panne");

      const result = await invite({
        objectiveId: 'o1',
        email: 'bob@apex.test',
        right: 'read',
        ownerId: 'alice',
      });

      expect(result).toMatchObject({ success: true });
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
      expect(afterDecline).toMatchObject({ success: true, data: { id: 'invitation-1', right: 'read' } });

      await cancel.execute({ objectiveId: 'o1', invitationId: 'invitation-1', ownerId: 'alice' });
      const afterCancel = await invite({
        objectiveId: 'o1',
        email: 'bob@apex.test',
        right: 'write',
        ownerId: 'alice',
      });
      expect(afterCancel).toMatchObject({ success: true, data: { id: 'invitation-2', right: 'write' } });

      expect(
        db.invitationsOf('o1').filter((invitation) => invitation.email === 'bob@apex.test'),
      ).toMatchObject([{ id: 'invitation-2', right: 'write' }]);
    });
  });

  describe('une instance par invitation', () => {
    it('ne laisse rien derrière elle, invitée ou non : ni instance en mémoire, ni état stocké', async () => {
      const { workflow, workflowStates, invite, emailSender } = createWorkflowHarness();
      const keys: string[] = [];
      vi.spyOn(workflowStates, 'save').mockImplementation(async (state) => void keys.push(state.id));

      // Invitée, refusée, puis défaite faute d'e-mail.
      await invite({ objectiveId: 'o1', email: 'bob@apex.test', right: 'read', ownerId: 'alice' });
      await invite({ objectiveId: 'o1', email: 'alice@apex.test', right: 'read', ownerId: 'alice' });
      emailSender.failure = new Error("Le service d'e-mail est en panne");
      await invite({ objectiveId: 'o1', email: 'nouveau@apex.test', right: 'read', ownerId: 'alice' });

      expect(workflow.activeInstanceCount).toBe(0);
      // Chaque invitation a eu sa propre instance, sauvegardée à chaque étape puis effacée.
      const instances = [...new Set(keys)];
      expect(instances).toHaveLength(3);
      for (const key of instances) {
        await expect(workflowStates.findById(key)).resolves.toBeNull();
      }
      expect(silentLogger.errors).toEqual([]);
    });

    it("deux invitations de la même adresse en même temps : une seule est enregistrée, l'autre est refusée", async () => {
      const { db, invite, emailSender } = createWorkflowHarness();
      const input = { objectiveId: 'o1', email: 'nouveau@apex.test', ownerId: 'alice' } as const;

      const results = await Promise.all([
        invite({ ...input, right: 'read' }),
        invite({ ...input, right: 'write' }),
      ]);

      expect(results.filter((result) => result.success)).toHaveLength(1);
      expect(results.filter((result) => !result.success)).toMatchObject([
        { error: { code: 'ALREADY_INVITED' } },
      ]);
      expect(db.invitationsOf('o1')).toHaveLength(1);
      expect(emailSender.outbox).toHaveLength(1);
    });

    it("à l'arrêt du serveur, une invitation en cours échoue : le geste ne reste pas en attente", async () => {
      const { workflow, invite, emailSender } = createWorkflowHarness();
      // Un service d'e-mail qui ne répond pas.
      let sending = false;
      vi.spyOn(emailSender, 'send').mockImplementation(() => {
        sending = true;
        return new Promise<void>(() => undefined);
      });

      const pending = invite({
        objectiveId: 'o1',
        email: 'nouveau@apex.test',
        right: 'read',
        ownerId: 'alice',
      });
      await vi.waitFor(() => expect(sending).toBe(true));
      await workflow.shutdown();

      await expect(pending).resolves.toMatchObject({
        success: false,
        error: { code: 'UNKNOWN_ERROR', message: expect.stringContaining('stopped before it finished') },
      });
      expect(workflow.activeInstanceCount).toBe(0);
    });
  });
});

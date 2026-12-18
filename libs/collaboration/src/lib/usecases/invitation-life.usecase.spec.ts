import { SequentialIdGenerator } from '@org/chore/testing';
import {
  createInMemoryCollaborationInfrastructure,
  seedCollaboration,
  seedInvitation,
  StandaloneTables,
} from '../../testing';
import { AcceptInvitationInput, AcceptInvitationUsecase } from './accept-invitation.usecase';
import { CancelInvitationUsecase } from './cancel-invitation.usecase';
import { DeclineInvitationInput, DeclineInvitationUsecase } from './decline-invitation.usecase';
import { InviteCollaboratorInput, InviteCollaboratorUsecase } from './invite-collaborator.usecase';

describe("La vie d'une invitation : annuler, accepter, refuser", () => {
  const setup = () => {
    const tables = new StandaloneTables();
    tables.addAccount({ id: 'alice', email: 'alice@apex.test', displayName: 'Alice Martin' });
    tables.addAccount({ id: 'bob', email: 'bob@apex.test' });
    tables.addAccount({ id: 'dave', email: 'dave@apex.test' });
    tables.addAccount({ id: 'mallory', email: 'mallory@apex.test' });

    tables.addObjective({ id: 'o1', ownerId: 'alice', title: 'Courir un marathon' });
    tables.addObjective({ id: 's1', ownerId: 'alice', parentId: 'o1' });
    tables.addObjective({ id: 'o2', ownerId: 'alice', title: 'Apprendre le piano' });
    tables.addObjective({ id: 'm1', ownerId: 'mallory' });

    const infra = createInMemoryCollaborationInfrastructure({ tables, accounts: tables.accounts });
    // Bob est invité en écriture sur o1, Dave en lecture.
    seedInvitation(infra.db, { id: 'i-bob', objectiveId: 'o1', email: 'bob@apex.test', right: 'write' });
    seedInvitation(infra.db, { id: 'i-dave', objectiveId: 'o1', email: 'dave@apex.test', right: 'read' });

    // Comme l'API : la personne connectée donne son id, et l'adresse et le nom de son compte.
    const account = (id: string) => {
      const row = [...tables.accounts.values()].find((candidate) => candidate.id === id);
      if (!row) throw new Error(`No account ${id}`);
      return { name: row.displayName ?? row.email, email: row.email };
    };
    const invite = new InviteCollaboratorUsecase(
      infra.treeLocator,
      infra.repository,
      infra.accountLookup,
      infra.emailComposer,
      infra.emailSender,
      new SequentialIdGenerator('invitation'),
    );
    const accept = new AcceptInvitationUsecase(infra.repository);
    const decline = new DeclineInvitationUsecase(infra.repository);

    return {
      ...infra,
      tables,
      invite: {
        execute: (input: Omit<InviteCollaboratorInput, 'invitedBy'>) =>
          invite.execute({ ...input, invitedBy: account(input.ownerId) }),
      },
      cancel: new CancelInvitationUsecase(infra.treeLocator, infra.repository),
      accept: {
        execute: (input: Omit<AcceptInvitationInput, 'inviteeEmail'>) =>
          accept.execute({ ...input, inviteeEmail: account(input.inviteeId).email }),
      },
      decline: {
        execute: (input: Omit<DeclineInvitationInput, 'inviteeEmail'>) =>
          decline.execute({ ...input, inviteeEmail: account(input.inviteeId).email }),
      },
    };
  };

  describe('annuler', () => {
    it('le propriétaire annule une invitation en attente, qui disparaît', async () => {
      const { db, cancel } = setup();

      const result = await cancel.execute({ objectiveId: 'o1', invitationId: 'i-bob', ownerId: 'alice' });

      expect(result).toEqual({ success: true, data: undefined });
      expect(db.invitationsOf('o1').map((invitation) => invitation.id)).toEqual(['i-dave']);
    });

    it("une autre personne, l'invité compris, ne trouve pas l'objectif (OBJECTIVE_NOT_FOUND)", async () => {
      const { db, cancel } = setup();

      for (const ownerId of ['mallory', 'bob']) {
        const result = await cancel.execute({ objectiveId: 'o1', invitationId: 'i-bob', ownerId });
        expect(result).toMatchObject({ success: false, error: { code: 'OBJECTIVE_NOT_FOUND' } });
      }

      expect(db.invitations.has('i-bob')).toBe(true);
    });

    it("ne trouve pas l'invitation d'un autre objectif que celui visé, ni une invitation inconnue (INVITATION_NOT_FOUND)", async () => {
      const { db, cancel } = setup();

      // o2 et l'étape s1 sont bien à Alice, mais l'invitation est sur o1.
      for (const [objectiveId, invitationId] of [
        ['o2', 'i-bob'],
        ['s1', 'i-bob'],
        ['o1', 'inconnue'],
      ]) {
        const result = await cancel.execute({ objectiveId, invitationId, ownerId: 'alice' });
        expect(result).toMatchObject({ success: false, error: { code: 'INVITATION_NOT_FOUND' } });
      }

      expect(db.invitations.has('i-bob')).toBe(true);
    });

    it("ne se joue pas deux fois : l'invitation annulée est introuvable", async () => {
      const { cancel } = setup();
      await cancel.execute({ objectiveId: 'o1', invitationId: 'i-bob', ownerId: 'alice' });

      const again = await cancel.execute({ objectiveId: 'o1', invitationId: 'i-bob', ownerId: 'alice' });

      expect(again).toMatchObject({ success: false, error: { code: 'INVITATION_NOT_FOUND' } });
    });
  });

  describe('accepter', () => {
    it("l'invité devient collaborateur avec le droit proposé, et l'invitation disparaît", async () => {
      const { db, accept } = setup();

      const result = await accept.execute({ invitationId: 'i-bob', inviteeId: 'bob' });

      expect(result).toEqual({ success: true, data: { objectiveId: 'o1', right: 'write' } });
      expect(db.collaborationsOf('o1')).toMatchObject([
        { objectiveId: 'o1', collaboratorId: 'bob', right: 'write', createdAt: expect.any(Date) },
      ]);
      expect(db.invitations.has('i-bob')).toBe(false);
    });

    it("deux acceptations ne créent pas deux collaborations : la seconde ne trouve plus l'invitation", async () => {
      const { db, accept } = setup();

      const [first, second] = await Promise.all([
        accept.execute({ invitationId: 'i-bob', inviteeId: 'bob' }),
        accept.execute({ invitationId: 'i-bob', inviteeId: 'bob' }),
      ]);

      expect(first).toMatchObject({ success: true });
      expect(second).toMatchObject({ success: false, error: { code: 'INVITATION_NOT_FOUND' } });
      expect(db.collaborationsOf('o1')).toHaveLength(1);
    });

    it("une personne dont l'adresse n'est pas celle de l'invitation ne la trouve pas (INVITATION_NOT_FOUND)", async () => {
      const { db, accept } = setup();

      const result = await accept.execute({ invitationId: 'i-bob', inviteeId: 'mallory' });

      expect(result).toMatchObject({ success: false, error: { code: 'INVITATION_NOT_FOUND' } });
      expect(db.collaborationsOf('o1')).toEqual([]);
      expect(db.invitations.has('i-bob')).toBe(true);
    });

    it('le compte reconnaît son adresse quelle que soit sa casse', async () => {
      const { accept, tables } = setup();
      tables.addAccount({ id: 'bob', email: 'Bob@Apex.Test' });

      const result = await accept.execute({ invitationId: 'i-bob', inviteeId: 'bob' });

      expect(result).toMatchObject({ success: true, data: { objectiveId: 'o1' } });
    });

    it("ne trouve pas une invitation annulée, ni celle d'un objectif effacé (INVITATION_NOT_FOUND)", async () => {
      const { db, accept, cancel, tables } = setup();
      seedInvitation(db, { id: 'i-bob-o2', objectiveId: 'o2', email: 'bob@apex.test', right: 'read' });

      await cancel.execute({ objectiveId: 'o1', invitationId: 'i-bob', ownerId: 'alice' });
      tables.eraseObjective('o2', db);

      for (const invitationId of ['i-bob', 'i-bob-o2', 'inconnue']) {
        const result = await accept.execute({ invitationId, inviteeId: 'bob' });
        expect(result).toMatchObject({ success: false, error: { code: 'INVITATION_NOT_FOUND' } });
      }
      expect(db.allCollaborations()).toEqual([]);
    });
  });

  describe('refuser', () => {
    it("l'invitation disparaît, et personne ne devient collaborateur", async () => {
      const { db, decline } = setup();

      const result = await decline.execute({ invitationId: 'i-bob', inviteeId: 'bob' });

      expect(result).toEqual({ success: true, data: undefined });
      expect(db.invitations.has('i-bob')).toBe(false);
      expect(db.collaborationsOf('o1')).toEqual([]);
    });

    it("une personne dont l'adresse n'est pas celle de l'invitation ne la trouve pas (INVITATION_NOT_FOUND)", async () => {
      const { db, decline } = setup();

      for (const [invitationId, inviteeId] of [
        ['i-bob', 'mallory'],
        ['i-dave', 'bob'],
        ['inconnue', 'bob'],
      ]) {
        const result = await decline.execute({ invitationId, inviteeId });
        expect(result).toMatchObject({ success: false, error: { code: 'INVITATION_NOT_FOUND' } });
      }

      expect(db.invitationsOf('o1').map((invitation) => invitation.id)).toEqual(['i-bob', 'i-dave']);
    });

    it('ne trouve pas une invitation annulée (INVITATION_NOT_FOUND)', async () => {
      const { cancel, decline } = setup();
      await cancel.execute({ objectiveId: 'o1', invitationId: 'i-bob', ownerId: 'alice' });

      const result = await decline.execute({ invitationId: 'i-bob', inviteeId: 'bob' });

      expect(result).toMatchObject({ success: false, error: { code: 'INVITATION_NOT_FOUND' } });
    });
  });

  describe('inviter de nouveau', () => {
    it('le propriétaire réinvite une adresse après un refus, puis après une annulation', async () => {
      const { db, invite, cancel, decline } = setup();

      await decline.execute({ invitationId: 'i-bob', inviteeId: 'bob' });
      const afterDecline = await invite.execute({
        objectiveId: 'o1',
        email: 'bob@apex.test',
        right: 'read',
        ownerId: 'alice',
      });
      expect(afterDecline).toMatchObject({ success: true, data: { id: 'invitation-1', right: 'read' } });

      await cancel.execute({ objectiveId: 'o1', invitationId: 'invitation-1', ownerId: 'alice' });
      const afterCancel = await invite.execute({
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

    it('une personne déjà collaboratrice qui accepte une autre invitation prend le droit proposé, sans doublon', async () => {
      const { db, accept } = setup();
      seedCollaboration(db, { objectiveId: 'o1', collaboratorId: 'bob', right: 'read' });

      const result = await accept.execute({ invitationId: 'i-bob', inviteeId: 'bob' });

      expect(result).toEqual({ success: true, data: { objectiveId: 'o1', right: 'write' } });
      expect(db.collaborationsOf('o1')).toMatchObject([{ collaboratorId: 'bob', right: 'write' }]);
    });
  });
});

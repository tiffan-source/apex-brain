import { SequentialIdGenerator } from '@org/chore/testing';
import {
  createInMemoryCollaborationInfrastructure,
  seedCollaboration,
  StandaloneTables,
} from '../../testing';
import { InviteCollaboratorInput, InviteCollaboratorUsecase } from './invite-collaborator.usecase';

describe('Inviter un collaborateur', () => {
  const setup = () => {
    const tables = new StandaloneTables();
    tables.addAccount({ id: 'alice', email: 'alice@apex.test', displayName: 'Alice Martin' });
    tables.addAccount({ id: 'bob', email: 'bob@apex.test' });
    tables.addAccount({ id: 'carol', email: 'carol@apex.test', displayName: 'Carol' });
    tables.addAccount({ id: 'mallory', email: 'mallory@apex.test' });

    tables.addObjective({ id: 'o1', ownerId: 'alice', title: 'Courir un marathon' });
    tables.addObjective({ id: 's1', ownerId: 'alice', parentId: 'o1', title: 'Préparer le corps' });
    tables.addTask({ id: 't1', objectiveId: 's1' });
    tables.addObjective({ id: 'm1', ownerId: 'mallory' });

    const infra = createInMemoryCollaborationInfrastructure({ tables, accounts: tables.accounts });
    // Carol collabore déjà à l'objectif d'Alice.
    seedCollaboration(infra.db, { objectiveId: 'o1', collaboratorId: 'carol', right: 'read' });

    const usecase = new InviteCollaboratorUsecase(
      infra.treeLocator,
      infra.repository,
      infra.accountLookup,
      infra.emailComposer,
      infra.emailSender,
      new SequentialIdGenerator('invitation'),
    );

    return {
      ...infra,
      tables,
      // Comme l'API : le propriétaire est la personne connectée, avec son nom et son adresse.
      invite: {
        execute: (input: Omit<InviteCollaboratorInput, 'invitedBy'>) => {
          const owner = tables.accounts.get(input.ownerId);
          if (!owner) throw new Error(`No account ${input.ownerId}`);
          return usecase.execute({
            ...input,
            invitedBy: { name: owner.displayName ?? owner.email, email: owner.email },
          });
        },
      },
    };
  };

  it("invite une adresse avec le droit de lecture : l'invitation est enregistrée et rendue entière", async () => {
    const { db, invite } = setup();

    const result = await invite.execute({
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
  });

  it("invite avec le droit d'écriture, et autant de personnes qu'elle veut", async () => {
    const { db, invite } = setup();

    for (const name of ['un', 'deux', 'trois', 'quatre', 'cinq']) {
      const result = await invite.execute({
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
    const { db, invite } = setup();

    await invite.execute({ objectiveId: 'o1', email: 'bob@apex.test', right: 'write', ownerId: 'alice' });

    expect(db.collaborationsOf('o1').map((collaboration) => collaboration.collaboratorId)).toEqual(['carol']);
  });

  describe('les refus', () => {
    it("ne trouve pas l'objectif d'une autre personne, ni un objectif inconnu, ni un pas (OBJECTIVE_NOT_FOUND)", async () => {
      const { db, invite, emailSender } = setup();

      for (const objectiveId of ['m1', 'inconnu', 't1']) {
        const result = await invite.execute({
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

    it("n'invite pas sur une étape : un objectif se partage avec tout son arbre (NOT_A_MAIN_OBJECTIVE)", async () => {
      const { db, invite } = setup();

      const result = await invite.execute({
        objectiveId: 's1',
        email: 'nouveau@apex.test',
        right: 'read',
        ownerId: 'alice',
      });

      expect(result).toMatchObject({ success: false, error: { code: 'NOT_A_MAIN_OBJECTIVE' } });
      expect(db.allInvitations()).toEqual([]);
    });

    it("n'invite pas sa propre adresse (CANNOT_INVITE_YOURSELF)", async () => {
      const { db, invite } = setup();

      const result = await invite.execute({
        objectiveId: 'o1',
        email: 'alice@apex.test',
        right: 'write',
        ownerId: 'alice',
      });

      expect(result).toMatchObject({ success: false, error: { code: 'CANNOT_INVITE_YOURSELF' } });
      expect(db.allInvitations()).toEqual([]);
    });

    it("n'invite pas deux fois la même adresse sur le même objectif (ALREADY_INVITED)", async () => {
      const { db, invite, emailSender } = setup();
      await invite.execute({
        objectiveId: 'o1',
        email: 'nouveau@apex.test',
        right: 'read',
        ownerId: 'alice',
      });

      const again = await invite.execute({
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
      const { db, invite } = setup();

      const result = await invite.execute({
        objectiveId: 'o1',
        email: 'carol@apex.test',
        right: 'write',
        ownerId: 'alice',
      });

      expect(result).toMatchObject({ success: false, error: { code: 'ALREADY_COLLABORATOR' } });
      expect(db.allInvitations()).toEqual([]);
    });

    it("refuse dans l'ordre : l'objectif d'un autre avant l'étape, l'étape avant sa propre adresse", async () => {
      const { invite } = setup();

      // Mallory vise une étape d'Alice : elle n'apprend pas que c'est une étape.
      expect(
        await invite.execute({
          objectiveId: 's1',
          email: 'nouveau@apex.test',
          right: 'read',
          ownerId: 'mallory',
        }),
      ).toMatchObject({ success: false, error: { code: 'OBJECTIVE_NOT_FOUND' } });

      expect(
        await invite.execute({
          objectiveId: 's1',
          email: 'alice@apex.test',
          right: 'read',
          ownerId: 'alice',
        }),
      ).toMatchObject({ success: false, error: { code: 'NOT_A_MAIN_OBJECTIVE' } });
    });
  });

  describe("l'adresse, comparée sans la casse ni les espaces autour", () => {
    it("enregistre l'adresse en minuscules", async () => {
      const { db, invite } = setup();

      const result = await invite.execute({
        objectiveId: 'o1',
        email: '  Nouveau@Apex.TEST ',
        right: 'read',
        ownerId: 'alice',
      });

      expect(result).toMatchObject({ success: true, data: { email: 'nouveau@apex.test' } });
      expect(db.invitationsOf('o1')).toMatchObject([{ email: 'nouveau@apex.test' }]);
    });

    it("reconnaît sa propre adresse, une adresse déjà invitée et celle d'un collaborateur, écrites autrement", async () => {
      const { invite } = setup();
      await invite.execute({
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
        const result = await invite.execute({ objectiveId: 'o1', email, right: 'read', ownerId: 'alice' });
        expect(result).toMatchObject({ success: false, error: { code } });
      }
    });
  });

  describe("l'e-mail", () => {
    it("part quand aucun compte n'a l'adresse, rédigé d'après qui invite et sur quel objectif", async () => {
      const { invite, emailComposer, emailSender } = setup();

      await invite.execute({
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

    it("n'enregistre rien si l'e-mail ne peut pas être rédigé (modèle introuvable ou mal saisi)", async () => {
      const { db, invite, emailComposer, emailSender } = setup();
      emailComposer.failure = new Error('Missing e-mail template');

      const result = await invite.execute({
        objectiveId: 'o1',
        email: 'nouveau@apex.test',
        right: 'read',
        ownerId: 'alice',
      });

      expect(result).toMatchObject({ success: false, error: { code: 'UNKNOWN_ERROR' } });
      expect(db.allInvitations()).toEqual([]);
      expect(emailSender.outbox).toEqual([]);
    });

    it("ne rédige rien pour un compte : un modèle en panne ne gêne pas son invitation", async () => {
      const { db, invite, emailComposer } = setup();
      emailComposer.failure = new Error('Missing e-mail template');

      const result = await invite.execute({
        objectiveId: 'o1',
        email: 'bob@apex.test',
        right: 'read',
        ownerId: 'alice',
      });

      expect(result).toMatchObject({ success: true });
      expect(db.invitationsOf('o1')).toHaveLength(1);
    });

    it("ne part pas quand un compte a l'adresse : il verra l'invitation dans l'application", async () => {
      const { db, invite, emailSender } = setup();

      const result = await invite.execute({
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
      const { invite } = setup();

      const withAccount = await invite.execute({
        objectiveId: 'o1',
        email: 'bob@apex.test',
        right: 'read',
        ownerId: 'alice',
      });
      const withoutAccount = await invite.execute({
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
      const { db, invite, emailSender } = setup();
      emailSender.failure = new Error("Le service d'e-mail est en panne");

      const failed = await invite.execute({
        objectiveId: 'o1',
        email: 'nouveau@apex.test',
        right: 'read',
        ownerId: 'alice',
      });

      expect(failed).toMatchObject({ success: false, error: { code: 'FAIL_TO_SEND_INVITATION' } });
      expect(db.allInvitations()).toEqual([]);

      emailSender.failure = null;
      const retried = await invite.execute({
        objectiveId: 'o1',
        email: 'nouveau@apex.test',
        right: 'read',
        ownerId: 'alice',
      });

      expect(retried).toMatchObject({ success: true, data: { email: 'nouveau@apex.test' } });
      expect(db.invitationsOf('o1')).toHaveLength(1);
      expect(emailSender.outbox).toHaveLength(1);
    });

    it("une panne du service d'e-mail ne gêne pas l'invitation d'un compte, qui n'en reçoit pas", async () => {
      const { db, invite, emailSender } = setup();
      emailSender.failure = new Error("Le service d'e-mail est en panne");

      const result = await invite.execute({
        objectiveId: 'o1',
        email: 'bob@apex.test',
        right: 'read',
        ownerId: 'alice',
      });

      expect(result).toMatchObject({ success: true });
      expect(db.invitationsOf('o1')).toHaveLength(1);
    });
  });
});

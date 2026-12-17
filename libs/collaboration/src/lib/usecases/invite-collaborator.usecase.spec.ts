import { SequentialIdGenerator } from '@org/chore/testing';
import {
  createInMemoryCollaborationInfrastructure,
  seedCollaboration,
  StandaloneTables,
} from '../../testing';
import { InviteCollaboratorUsecase } from './invite-collaborator.usecase';

describe('Inviter un collaborateur', () => {
  const setup = () => {
    const tables = new StandaloneTables();
    tables.addPerson({ id: 'alice', email: 'alice@apex.test', displayName: 'Alice Martin' });
    tables.addPerson({ id: 'bob', email: 'bob@apex.test' });
    tables.addPerson({ id: 'carol', email: 'carol@apex.test', displayName: 'Carol' });
    tables.addPerson({ id: 'dave', email: 'dave@apex.test', confirmed: false });
    tables.addPerson({ id: 'mallory', email: 'mallory@apex.test' });

    tables.addObjective({ id: 'o1', ownerId: 'alice', title: 'Courir un marathon' });
    tables.addObjective({ id: 's1', ownerId: 'alice', parentId: 'o1', title: 'Préparer le corps' });
    tables.addTask({ id: 't1', objectiveId: 's1' });
    tables.addObjective({ id: 'm1', ownerId: 'mallory' });

    const infra = createInMemoryCollaborationInfrastructure({ tables, accounts: tables.accounts });
    // Carol collabore déjà à l'objectif d'Alice.
    seedCollaboration(infra.db, { objectiveId: 'o1', collaboratorId: 'carol', right: 'read' });

    return {
      ...infra,
      tables,
      invite: new InviteCollaboratorUsecase(
        infra.treeLocator,
        infra.repository,
        infra.peopleDirectory,
        infra.mailer,
        new SequentialIdGenerator('invitation'),
      ),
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
      const { db, invite, mailer } = setup();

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
      expect(mailer.outbox).toEqual([]);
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
      const { db, invite, mailer } = setup();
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
      expect(mailer.outbox).toHaveLength(1);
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
    it("part quand aucun compte n'a l'adresse : il dit qui invite et sur quel objectif", async () => {
      const { invite, mailer } = setup();

      await invite.execute({
        objectiveId: 'o1',
        email: 'Nouveau@apex.test',
        right: 'read',
        ownerId: 'alice',
      });

      expect(mailer.outbox).toEqual([
        {
          to: 'nouveau@apex.test',
          invitedBy: { name: 'Alice Martin', email: 'alice@apex.test' },
          objectiveTitle: 'Courir un marathon',
        },
      ]);
    });

    it("part aussi quand le compte de l'adresse ne l'a pas confirmée", async () => {
      const { invite, mailer } = setup();

      await invite.execute({ objectiveId: 'o1', email: 'dave@apex.test', right: 'read', ownerId: 'alice' });

      expect(mailer.outbox.map((email) => email.to)).toEqual(['dave@apex.test']);
    });

    it("ne part pas quand un compte confirmé a l'adresse : il verra l'invitation dans l'application", async () => {
      const { db, invite, mailer } = setup();

      const result = await invite.execute({
        objectiveId: 'o1',
        email: 'bob@apex.test',
        right: 'write',
        ownerId: 'alice',
      });

      expect(result).toMatchObject({ success: true });
      expect(db.invitationsOf('o1')).toMatchObject([{ email: 'bob@apex.test', right: 'write' }]);
      expect(mailer.outbox).toEqual([]);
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

    it("donne l'adresse du propriétaire pour nom quand il n'en a pas donné", async () => {
      const { invite, mailer, tables } = setup();
      tables.addObjective({ id: 'b1', ownerId: 'bob', title: 'Apprendre le piano' });

      await invite.execute({ objectiveId: 'b1', email: 'nouveau@apex.test', right: 'read', ownerId: 'bob' });

      expect(mailer.outbox).toEqual([
        {
          to: 'nouveau@apex.test',
          invitedBy: { name: 'bob@apex.test', email: 'bob@apex.test' },
          objectiveTitle: 'Apprendre le piano',
        },
      ]);
    });

    it("s'il ne part pas, le geste échoue et l'invitation est défaite : le propriétaire peut recommencer", async () => {
      const { db, invite, mailer } = setup();
      mailer.failure = new Error("Le service d'e-mail est en panne");

      const failed = await invite.execute({
        objectiveId: 'o1',
        email: 'nouveau@apex.test',
        right: 'read',
        ownerId: 'alice',
      });

      expect(failed).toMatchObject({ success: false, error: { code: 'FAIL_TO_SEND_INVITATION' } });
      expect(db.allInvitations()).toEqual([]);

      mailer.failure = null;
      const retried = await invite.execute({
        objectiveId: 'o1',
        email: 'nouveau@apex.test',
        right: 'read',
        ownerId: 'alice',
      });

      expect(retried).toMatchObject({ success: true, data: { email: 'nouveau@apex.test' } });
      expect(db.invitationsOf('o1')).toHaveLength(1);
      expect(mailer.outbox).toHaveLength(1);
    });

    it("une panne du service d'e-mail ne gêne pas l'invitation d'un compte confirmé, qui n'en reçoit pas", async () => {
      const { db, invite, mailer } = setup();
      mailer.failure = new Error("Le service d'e-mail est en panne");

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

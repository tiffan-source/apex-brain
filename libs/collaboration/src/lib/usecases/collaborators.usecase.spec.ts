import {
  createInMemoryCollaborationInfrastructure,
  seedCollaboration,
  StandaloneTables,
} from '../../testing';
import { ChangeCollaboratorRightUsecase } from './change-collaborator-right.usecase';
import { LeaveObjectiveUsecase } from './leave-objective.usecase';
import { RemoveCollaboratorUsecase } from './remove-collaborator.usecase';

describe('Les collaborateurs : changer un droit, retirer, quitter', () => {
  const setup = () => {
    const tables = new StandaloneTables();
    tables.addPerson({ id: 'alice', email: 'alice@apex.test', displayName: 'Alice Martin' });
    tables.addPerson({ id: 'bob', email: 'bob@apex.test', displayName: 'Bob' });
    tables.addPerson({ id: 'carol', email: 'carol@apex.test' });
    tables.addPerson({ id: 'mallory', email: 'mallory@apex.test' });

    tables.addObjective({ id: 'o1', ownerId: 'alice' });
    tables.addObjective({ id: 's1', ownerId: 'alice', parentId: 'o1' });
    tables.addTask({ id: 't1', objectiveId: 's1' });
    tables.addObjective({ id: 'o2', ownerId: 'alice' });

    const infra = createInMemoryCollaborationInfrastructure({ tables, accounts: tables.accounts });
    // Bob écrit sur o1, Carol le lit ; personne ne collabore à o2.
    seedCollaboration(infra.db, { objectiveId: 'o1', collaboratorId: 'bob', right: 'write' });
    seedCollaboration(infra.db, { objectiveId: 'o1', collaboratorId: 'carol', right: 'read' });

    return {
      ...infra,
      tables,
      changeRight: new ChangeCollaboratorRightUsecase(
        infra.treeLocator,
        infra.repository,
        infra.peopleDirectory,
      ),
      remove: new RemoveCollaboratorUsecase(infra.treeLocator, infra.repository),
      leave: new LeaveObjectiveUsecase(infra.treeLocator, infra.repository),
    };
  };

  const rightsOn = (db: ReturnType<typeof setup>['db'], objectiveId: string) =>
    Object.fromEntries(db.collaborationsOf(objectiveId).map((row) => [row.collaboratorId, row.right]));

  describe('changer le droit', () => {
    it("le propriétaire passe un collaborateur de l'écriture à la lecture, et rend le collaborateur entier", async () => {
      const { db, changeRight } = setup();

      const result = await changeRight.execute({
        objectiveId: 'o1',
        collaboratorId: 'bob',
        right: 'read',
        ownerId: 'alice',
      });

      expect(result).toEqual({
        success: true,
        data: { id: 'bob', name: 'Bob', email: 'bob@apex.test', right: 'read' },
      });
      expect(rightsOn(db, 'o1')).toEqual({ bob: 'read', carol: 'read' });
    });

    it("passe un collaborateur de la lecture à l'écriture ; son nom vaut son adresse quand il n'en a pas donné", async () => {
      const { db, changeRight } = setup();

      const result = await changeRight.execute({
        objectiveId: 'o1',
        collaboratorId: 'carol',
        right: 'write',
        ownerId: 'alice',
      });

      expect(result).toEqual({
        success: true,
        data: { id: 'carol', name: 'carol@apex.test', email: 'carol@apex.test', right: 'write' },
      });
      expect(rightsOn(db, 'o1')).toEqual({ bob: 'write', carol: 'write' });
    });

    it('redonner le même droit réussit', async () => {
      const { db, changeRight } = setup();

      const result = await changeRight.execute({
        objectiveId: 'o1',
        collaboratorId: 'bob',
        right: 'write',
        ownerId: 'alice',
      });

      expect(result).toMatchObject({ success: true, data: { id: 'bob', right: 'write' } });
      expect(rightsOn(db, 'o1')).toEqual({ bob: 'write', carol: 'read' });
    });

    it("une autre personne, collaborateur compris, ne trouve pas l'objectif (OBJECTIVE_NOT_FOUND)", async () => {
      const { db, changeRight } = setup();

      for (const ownerId of ['mallory', 'bob', 'carol']) {
        const result = await changeRight.execute({
          objectiveId: 'o1',
          collaboratorId: 'carol',
          right: 'write',
          ownerId,
        });
        expect(result).toMatchObject({ success: false, error: { code: 'OBJECTIVE_NOT_FOUND' } });
      }

      expect(rightsOn(db, 'o1')).toEqual({ bob: 'write', carol: 'read' });
    });

    it('ne trouve pas une personne qui ne collabore pas à cet objectif (COLLABORATOR_NOT_FOUND)', async () => {
      const { db, changeRight } = setup();

      // Mallory ne collabore nulle part ; Bob collabore à o1, pas à o2 ni à l'étape s1 elle-même.
      for (const [objectiveId, collaboratorId] of [
        ['o1', 'mallory'],
        ['o1', 'inconnu'],
        ['o2', 'bob'],
        ['s1', 'bob'],
        ['o1', 'alice'],
      ]) {
        const result = await changeRight.execute({
          objectiveId,
          collaboratorId,
          right: 'read',
          ownerId: 'alice',
        });
        expect(result).toMatchObject({ success: false, error: { code: 'COLLABORATOR_NOT_FOUND' } });
      }

      expect(rightsOn(db, 'o1')).toEqual({ bob: 'write', carol: 'read' });
      expect(db.collaborationsOf('o2')).toEqual([]);
    });
  });

  describe('retirer', () => {
    it('le propriétaire retire un collaborateur : sa collaboration prend fin', async () => {
      const { db, remove } = setup();

      const result = await remove.execute({ objectiveId: 'o1', collaboratorId: 'bob', ownerId: 'alice' });

      expect(result).toEqual({ success: true, data: undefined });
      expect(rightsOn(db, 'o1')).toEqual({ carol: 'read' });
    });

    it("une autre personne, collaborateur compris, ne trouve pas l'objectif (OBJECTIVE_NOT_FOUND)", async () => {
      const { db, remove } = setup();

      for (const ownerId of ['mallory', 'bob', 'carol']) {
        const result = await remove.execute({ objectiveId: 'o1', collaboratorId: 'carol', ownerId });
        expect(result).toMatchObject({ success: false, error: { code: 'OBJECTIVE_NOT_FOUND' } });
      }

      expect(rightsOn(db, 'o1')).toEqual({ bob: 'write', carol: 'read' });
    });

    it('ne trouve pas une personne qui ne collabore pas à cet objectif, ni un collaborateur déjà retiré (COLLABORATOR_NOT_FOUND)', async () => {
      const { db, remove } = setup();
      await remove.execute({ objectiveId: 'o1', collaboratorId: 'bob', ownerId: 'alice' });

      for (const [objectiveId, collaboratorId] of [
        ['o1', 'bob'],
        ['o1', 'mallory'],
        ['o2', 'carol'],
        ['s1', 'carol'],
      ]) {
        const result = await remove.execute({ objectiveId, collaboratorId, ownerId: 'alice' });
        expect(result).toMatchObject({ success: false, error: { code: 'COLLABORATOR_NOT_FOUND' } });
      }

      expect(rightsOn(db, 'o1')).toEqual({ carol: 'read' });
    });
  });

  describe('quitter', () => {
    it("le collaborateur quitte l'objectif quand il veut, quel que soit son droit", async () => {
      const { db, leave } = setup();

      expect(await leave.execute({ objectiveId: 'o1', collaboratorId: 'carol' })).toEqual({
        success: true,
        data: undefined,
      });
      expect(await leave.execute({ objectiveId: 'o1', collaboratorId: 'bob' })).toEqual({
        success: true,
        data: undefined,
      });

      expect(db.collaborationsOf('o1')).toEqual([]);
    });

    it("ne met fin qu'à sa propre collaboration", async () => {
      const { db, leave } = setup();

      await leave.execute({ objectiveId: 'o1', collaboratorId: 'bob' });

      expect(rightsOn(db, 'o1')).toEqual({ carol: 'read' });
    });

    it('le propriétaire ne quitte pas son propre objectif (OWNER_CANNOT_LEAVE)', async () => {
      const { db, leave } = setup();

      const result = await leave.execute({ objectiveId: 'o1', collaboratorId: 'alice' });

      expect(result).toMatchObject({ success: false, error: { code: 'OWNER_CANNOT_LEAVE' } });
      expect(rightsOn(db, 'o1')).toEqual({ bob: 'write', carol: 'read' });
    });

    it("une personne étrangère ne trouve pas l'objectif, pas plus qu'un ancien collaborateur (OBJECTIVE_NOT_FOUND)", async () => {
      const { leave } = setup();
      await leave.execute({ objectiveId: 'o1', collaboratorId: 'bob' });

      for (const [objectiveId, collaboratorId] of [
        ['o1', 'mallory'],
        ['o1', 'bob'],
        ['o2', 'carol'],
        ['inconnu', 'carol'],
        ['t1', 'alice'],
      ]) {
        const result = await leave.execute({ objectiveId, collaboratorId });
        expect(result).toMatchObject({ success: false, error: { code: 'OBJECTIVE_NOT_FOUND' } });
      }
    });
  });
});

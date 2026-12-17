import { createInMemoryCollaborationInfrastructure, seedCollaboration, StandaloneTables } from '../testing';
import { TreePlaces } from './tree-places';

describe("La place d'une personne sur un arbre", () => {
  const setup = () => {
    const tables = new StandaloneTables();
    // L'arbre d'Alice : un objectif principal, une étape, une étape de cette étape, et un pas.
    tables.addObjective({ id: 'o1', ownerId: 'alice' });
    tables.addObjective({ id: 's1', ownerId: 'alice', parentId: 'o1' });
    tables.addObjective({ id: 's2', ownerId: 'alice', parentId: 's1' });
    tables.addTask({ id: 't1', objectiveId: 's2' });
    // Un autre objectif d'Alice, que personne ne partage.
    tables.addObjective({ id: 'o2', ownerId: 'alice' });
    tables.addTask({ id: 't2', objectiveId: 'o2' });

    const infra = createInMemoryCollaborationInfrastructure({ tables, accounts: tables.accounts });
    seedCollaboration(infra.db, { objectiveId: 'o1', collaboratorId: 'bob', right: 'write' });
    seedCollaboration(infra.db, { objectiveId: 'o1', collaboratorId: 'carol', right: 'read' });

    return { ...infra, tables, places: new TreePlaces(infra.treeLocator, infra.repository) };
  };

  const everyElement = [
    ["l'objectif principal", 'o1'],
    ['une étape', 's1'],
    ["l'étape d'une étape", 's2'],
    ['un pas', 't1'],
  ] as const;

  describe.each(everyElement)('à partir de %s', (_label, elementId) => {
    it("la personne qui a créé l'objectif en est le propriétaire", async () => {
      const { places } = setup();

      expect(await places.of('alice', elementId)).toEqual({
        type: 'owner',
        ownerId: 'alice',
        mainObjectiveId: 'o1',
      });
    });

    it("un collaborateur y a son droit, l'écriture ou la lecture, avec le propriétaire et l'objectif principal", async () => {
      const { places } = setup();

      expect(await places.of('bob', elementId)).toEqual({
        type: 'write',
        ownerId: 'alice',
        mainObjectiveId: 'o1',
      });
      expect(await places.of('carol', elementId)).toEqual({
        type: 'read',
        ownerId: 'alice',
        mainObjectiveId: 'o1',
      });
    });

    it("une personne étrangère n'y a aucune place, et n'apprend rien de l'arbre", async () => {
      const { places } = setup();

      expect(await places.of('mallory', elementId)).toEqual({ type: 'none' });
    });
  });

  it("un collaborateur n'a aucune place sur les autres objectifs du propriétaire", async () => {
    const { places } = setup();

    expect(await places.of('bob', 'o2')).toEqual({ type: 'none' });
    expect(await places.of('bob', 't2')).toEqual({ type: 'none' });
  });

  it("personne n'a de place sur ce qui n'existe pas", async () => {
    const { places } = setup();

    expect(await places.of('alice', 'inconnu')).toEqual({ type: 'none' });
    expect(await places.of('bob', 'inconnu')).toEqual({ type: 'none' });
  });

  it('un droit changé ou retiré compte dès la demande suivante', async () => {
    const { places, repository } = setup();

    await repository.updateRight('o1', 'bob', 'read', 'alice');
    expect(await places.of('bob', 't1')).toMatchObject({ type: 'read' });

    await repository.deleteCollaboration('o1', 'bob', 'alice');
    expect(await places.of('bob', 't1')).toEqual({ type: 'none' });
  });
});

import { InMemoryTreeLocator, InMemoryTreeRights, LocatedObjectiveRow, LocatedTaskRow } from '../testing';
import { rightCovers, TreePlaces } from './tree-places';

describe("La place d'une personne sur un arbre", () => {
  const setup = () => {
    const objectives = new Map<string, LocatedObjectiveRow>();
    const tasks = new Map<string, LocatedTaskRow>();
    const addObjective = (id: string, ownerId: string, parentId: string | null = null) =>
      objectives.set(id, { id, ownerId, parentId });

    // L'arbre d'Alice : un objectif principal, une étape, une étape de cette étape, et un pas.
    addObjective('o1', 'alice');
    addObjective('s1', 'alice', 'o1');
    addObjective('s2', 'alice', 's1');
    tasks.set('t1', { objectiveId: 's2' });
    // Un autre objectif d'Alice, où personne n'a reçu de droit.
    addObjective('o2', 'alice');
    tasks.set('t2', { objectiveId: 'o2' });

    const rights = new InMemoryTreeRights();
    rights.grant('bob', 'o1', 'write');
    rights.grant('carol', 'o1', 'read');

    return { rights, places: new TreePlaces(new InMemoryTreeLocator({ objectives, tasks }), rights) };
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

    it("qui y a reçu un droit y a ce droit, l'écriture ou la lecture, avec le propriétaire et l'objectif principal", async () => {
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

  it('un droit sur un arbre ne donne aucune place sur les autres objectifs du propriétaire', async () => {
    const { places } = setup();

    expect(await places.of('bob', 'o2')).toEqual({ type: 'none' });
    expect(await places.of('bob', 't2')).toEqual({ type: 'none' });
  });

  it("personne n'a de place sur ce qui n'existe pas", async () => {
    const { places } = setup();

    expect(await places.of('alice', 'inconnu')).toEqual({ type: 'none' });
    expect(await places.of('bob', 'inconnu')).toEqual({ type: 'none' });
  });

  it('le propriétaire reste le propriétaire, même si un droit porte son nom', async () => {
    const { places, rights } = setup();
    rights.grant('alice', 'o1', 'read');

    expect(await places.of('alice', 't1')).toMatchObject({ type: 'owner' });
  });

  it('un droit changé ou retiré compte dès la demande suivante', async () => {
    const { places, rights } = setup();

    rights.grant('bob', 'o1', 'read');
    expect(await places.of('bob', 't1')).toMatchObject({ type: 'read' });

    rights.revoke('bob', 'o1');
    expect(await places.of('bob', 't1')).toEqual({ type: 'none' });
  });
});

describe("Ce qu'un droit couvre", () => {
  it('la lecture ne couvre que voir', () => {
    expect(rightCovers('read', 'read')).toBe(true);
    expect(rightCovers('read', 'write')).toBe(false);
  });

  it("l'écriture couvre voir, créer et changer", () => {
    expect(rightCovers('write', 'read')).toBe(true);
    expect(rightCovers('write', 'write')).toBe(true);
  });

  it('aucun droit ne couvre ce qui revient au propriétaire', () => {
    expect(rightCovers('read', 'owner')).toBe(false);
    expect(rightCovers('write', 'owner')).toBe(false);
  });
});

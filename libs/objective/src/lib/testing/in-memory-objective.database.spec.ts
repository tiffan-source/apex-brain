import { createInMemoryObjectiveInfrastructure } from './in-memory-objective.database';
import { seedObjective, seedTask } from './seed';

describe('InMemoryObjectiveRepository.updateFields', () => {
  const dueDate = new Date('2027-04-01T00:00:00.000Z');

  const setup = () => {
    const infra = createInMemoryObjectiveInfrastructure();
    seedObjective(infra.db, {
      id: 'o1',
      ownerId: 'alice',
      title: 'Courir',
      description: 'Avant',
      why: 'Parce que',
      dueDate,
      done: true,
    });
    seedObjective(infra.db, { id: 's1', ownerId: 'alice', parentId: 'o1' });
    seedTask(infra.db, { id: 't1', ownerId: 'alice', objectiveId: 'o1' });
    return infra;
  };

  it("ne change que les champs donnés et rend l'élément enregistré, sans ses enfants", async () => {
    const { db, objectiveRepository } = setup();
    const before = { ...db.objectives.get('o1') };

    const updated = await objectiveRepository.updateFields('o1', { title: 'Courir un marathon' }, 'alice');

    expect(db.objectives.get('o1')).toEqual({ ...before, title: 'Courir un marathon' });
    expect(updated).toMatchObject({
      id: 'o1',
      title: 'Courir un marathon',
      description: 'Avant',
      why: 'Parce que',
      dueDate,
      done: true,
    });
    expect(updated?.tasks).toEqual([]);
    expect(updated?.subObjectives).toEqual([]);
  });

  it('retire une échéance avec `null`, et ne change rien sans aucun champ', async () => {
    const { db, objectiveRepository } = setup();

    await objectiveRepository.updateFields('o1', { dueDate: null }, 'alice');
    expect(db.objectives.get('o1')?.dueDate).toBeNull();

    const unchanged = await objectiveRepository.updateFields('o1', {}, 'alice');
    expect(unchanged).toMatchObject({ id: 'o1', title: 'Courir' });
  });

  it("répond « introuvable » pour un élément absent ou d'une autre personne, sans rien créer", async () => {
    const { db, objectiveRepository } = setup();

    await expect(objectiveRepository.updateFields('o1', { title: 'Volé' }, 'mallory')).resolves.toBeNull();
    await expect(objectiveRepository.updateFields('absent', { title: 'Créé' }, 'alice')).resolves.toBeNull();

    expect(db.objectives.get('o1')?.title).toBe('Courir');
    expect(db.objectives.has('absent')).toBe(false);
  });

  it("lève une erreur quand l'écriture n'aboutit pas", async () => {
    const { db, objectiveRepository } = setup();
    db.failWrites = true;

    await expect(objectiveRepository.updateFields('o1', { title: 'Perdu' }, 'alice')).rejects.toThrow();
  });
});

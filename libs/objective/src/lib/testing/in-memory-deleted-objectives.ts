import { DeletedObjectives } from '../protocols/deleted-objectives';
import type { InMemoryObjectiveDatabase } from './in-memory-objective.database';

/** Comme le trigger de la base : chaque objectif principal supprimé y est noté, une étape non. */
export class InMemoryDeletedObjectives extends DeletedObjectives {
  private readonly ids = new Set<string>();

  constructor(db: InMemoryObjectiveDatabase) {
    super();
    db.onObjectiveDeleted(({ id, parentId }) => {
      if (!parentId) this.ids.add(id);
    });
  }

  async findAll(): Promise<string[]> {
    return [...this.ids];
  }

  async remove(objectiveId: string): Promise<void> {
    this.ids.delete(objectiveId);
  }
}

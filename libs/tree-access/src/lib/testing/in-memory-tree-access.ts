import { TreeLocation, TreeLocator } from '../protocols/tree-locator';
import { TreeRight, TreeRights } from '../protocols/tree-rights';

/** Ce que le localisateur lit d'un objectif ou d'une étape : à qui il est, et ce qui le porte. */
export type LocatedObjectiveRow = {
  id: string;
  ownerId: string;
  /** L'objectif ou l'étape qui le porte ; `null` pour un objectif principal. */
  parentId: string | null;
};

/** Ce qu'il lit d'un pas : l'objectif ou l'étape qui le porte. */
export type LocatedTaskRow = {
  objectiveId: string;
};

/**
 * Les tables où se lisent les arbres. Dans l'application de test, ce sont celles de la doublure du
 * domaine objectif, que cette bibliothèque n'importe pas.
 */
export type TreeTables = {
  readonly objectives: ReadonlyMap<string, LocatedObjectiveRow>;
  readonly tasks: ReadonlyMap<string, LocatedTaskRow>;
};

/** Comme l'adaptateur Supabase : remonter de l'élément à l'objectif principal de son arbre. */
export class InMemoryTreeLocator extends TreeLocator {
  constructor(private readonly tables: TreeTables) {
    super();
  }

  async locate(elementId: string): Promise<TreeLocation | null> {
    const task = this.tables.tasks.get(elementId);
    let row = this.tables.objectives.get(task ? task.objectiveId : elementId);
    if (!row) return null;

    while (row.parentId) {
      row = this.tables.objectives.get(row.parentId);
      if (!row) return null;
    }

    return { mainObjectiveId: row.id, ownerId: row.ownerId };
  }
}

/** Des droits donnés et retirés à la main, pour tester le mécanisme sans le domaine qui les tient. */
export class InMemoryTreeRights extends TreeRights {
  private readonly granted = new Map<string, TreeRight>();

  /** Donner un droit à une personne sur un arbre, ou changer celui qu'elle y a. */
  grant(personId: string, mainObjectiveId: string, right: TreeRight): void {
    this.granted.set(keyOf(personId, mainObjectiveId), right);
  }

  /** Retirer à une personne son droit sur un arbre. */
  revoke(personId: string, mainObjectiveId: string): void {
    this.granted.delete(keyOf(personId, mainObjectiveId));
  }

  async rightOf(personId: string, mainObjectiveId: string): Promise<TreeRight | null> {
    return this.granted.get(keyOf(personId, mainObjectiveId)) ?? null;
  }
}

const keyOf = (personId: string, mainObjectiveId: string) => JSON.stringify([personId, mainObjectiveId]);

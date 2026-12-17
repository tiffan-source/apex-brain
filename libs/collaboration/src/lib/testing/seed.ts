import { Collaboration } from '../models/collaboration';
import { Invitation } from '../models/invitation';
import {
  AccountRow,
  InMemoryCollaborationDatabase,
  TreeObjectiveRow,
  TreeTaskRow,
} from './in-memory-collaboration.database';

/**
 * Des tables d'objectifs, de pas et de comptes à remplir soi-même : de quoi tester la collaboration
 * seule, sans la doublure du domaine objectif ni celle du fournisseur d'identité.
 */
export class StandaloneTables {
  readonly objectives = new Map<string, TreeObjectiveRow>();
  readonly tasks = new Map<string, TreeTaskRow>();
  readonly accounts = new Map<string, AccountRow>();

  private clock = 0;

  /** Poser un objectif principal, ou une étape avec `parentId`. */
  addObjective(row: Partial<Omit<TreeObjectiveRow, 'createdAt'>> & { id: string; ownerId: string }): void {
    this.objectives.set(row.id, {
      title: `Objectif ${row.id}`,
      description: null,
      why: null,
      dueDate: null,
      done: false,
      parentId: null,
      ...row,
      createdAt: this.tick(),
    });
  }

  /** Poser un pas sous un objectif ou une étape. */
  addTask(row: Partial<Omit<TreeTaskRow, 'createdAt'>> & { id: string; objectiveId: string }): void {
    this.tasks.set(row.id, {
      title: `Pas ${row.id}`,
      importance: 3,
      urgency: 2,
      done: false,
      ...row,
      createdAt: this.tick(),
    });
  }

  /** Créer un compte : son adresse est confirmée, sauf mention contraire. */
  addPerson(row: Partial<AccountRow> & { id: string; email: string }): void {
    this.accounts.set(row.id, { confirmed: true, ...row });
  }

  /**
   * Effacer un objectif principal comme le fait la base : son arbre disparaît, et par cascade ses
   * invitations et ses collaborations.
   */
  eraseObjective(objectiveId: string, db: InMemoryCollaborationDatabase): void {
    const erased = new Set([objectiveId]);
    let grew = true;
    while (grew) {
      grew = false;
      for (const row of this.objectives.values()) {
        if (row.parentId && erased.has(row.parentId) && !erased.has(row.id)) {
          erased.add(row.id);
          grew = true;
        }
      }
    }

    for (const task of [...this.tasks.values()]) {
      if (erased.has(task.objectiveId)) this.tasks.delete(task.id);
    }
    for (const id of erased) this.objectives.delete(id);
    db.deleteObjective(objectiveId);
  }

  private tick(): number {
    this.clock += 1;
    return this.clock;
  }
}

/** Poser une collaboration directement en base pour préparer un test. */
export function seedCollaboration(
  db: InMemoryCollaborationDatabase,
  row: { objectiveId: string; collaboratorId: string; right: 'read' | 'write' },
): void {
  db.putCollaboration(new Collaboration(row.objectiveId, row.collaboratorId, row.right, db.now()));
}

/** Poser une invitation en attente directement en base pour préparer un test. */
export function seedInvitation(
  db: InMemoryCollaborationDatabase,
  row: { id: string; objectiveId: string; email: string; right: 'read' | 'write' },
): void {
  db.invitations.set(row.id, new Invitation(row.id, row.objectiveId, row.email, row.right, db.now()));
}

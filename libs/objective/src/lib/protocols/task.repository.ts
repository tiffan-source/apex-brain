import { Task } from '../models/task';

/**
 * Port de persistance des pas, filtré par propriétaire comme `ObjectiveRepository`.
 */
export abstract class TaskRepository {
  /**
   * Insérer un pas sous un objectif ou une étape : une seule ligne. Rend le pas tel qu'il est
   * enregistré. Lève `ObjectiveNotFoundError` si le porteur n'existe pas (ou plus) pour ce
   * propriétaire, `FailToSaveObjectiveError` si l'écriture n'aboutit pas.
   */
  abstract insert(task: Task, objectiveId: string, ownerId: string): Promise<Task>;

  abstract findById(taskId: string, ownerId: string): Promise<Task | null>;

  /** Rend `false` si l'enregistrement n'a pas abouti (dont : pas introuvable pour ce propriétaire). */
  abstract update(task: Task, ownerId: string): Promise<boolean>;

  /** Rend `false` si rien n'a été supprimé (introuvable pour ce propriétaire) ; une panne lève une erreur. */
  abstract delete(taskId: string, ownerId: string): Promise<boolean>;

  /** Tous les pas de la personne, avec leur `objectiveId`. */
  abstract getAllUserTasks(userId: string): Promise<Task[]>;
}

import { Task } from '../models/task';

/** Les champs d'un pas qu'une écriture peut changer. Un champ absent reste tel qu'enregistré. */
export type TaskChanges = Partial<Pick<Task, 'title' | 'importance' | 'urgency' | 'done'>>;

/**
 * Port de persistance des pas, filtré par propriétaire comme `ObjectiveRepository`.
 */
export abstract class TaskRepository {
  abstract findById(taskId: string, ownerId: string): Promise<Task | null>;

  /**
   * N'écrit que les champs reçus, et rend le pas tel qu'il est enregistré ensuite. `null` si le pas
   * est introuvable pour ce propriétaire (rien n'est créé) ; une panne lève une erreur.
   */
  abstract updateFields(taskId: string, changes: TaskChanges, ownerId: string): Promise<Task | null>;

  /** Rend `false` si rien n'a été supprimé (introuvable pour ce propriétaire) ; une panne lève une erreur. */
  abstract delete(taskId: string, ownerId: string): Promise<boolean>;

  /** Tous les pas de la personne, avec leur `objectiveId`. */
  abstract getAllUserTasks(userId: string): Promise<Task[]>;
}

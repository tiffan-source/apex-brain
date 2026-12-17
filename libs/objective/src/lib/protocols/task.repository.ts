import { Task } from '../models/task';

/** Les champs d'un pas qu'une écriture peut changer. Un champ absent reste tel qu'enregistré. */
export type TaskChanges = Partial<
  Pick<Task, 'title' | 'importance' | 'urgency' | 'done' | 'objectiveId'>
>;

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

  /**
   * N'écrit que les champs reçus, et rend le pas tel qu'il est enregistré ensuite. `null` si le pas
   * est introuvable pour ce propriétaire (rien n'est créé) ; une panne lève une erreur.
   * Un nouveau porteur (`objectiveId`) qui n'est pas un objectif ou une étape de ce propriétaire
   * lève `ObjectiveNotFoundError`, sans rien écrire.
   */
  abstract updateFields(taskId: string, changes: TaskChanges, ownerId: string): Promise<Task | null>;

  /** Rend `false` si rien n'a été supprimé (introuvable pour ce propriétaire) ; une panne lève une erreur. */
  abstract delete(taskId: string, ownerId: string): Promise<boolean>;

  /** Tous les pas de la personne, avec leur `objectiveId`. */
  abstract getAllUserTasks(userId: string): Promise<Task[]>;
}

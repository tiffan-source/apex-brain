import { Objective } from '../models/objective';

/** Les champs d'un objectif ou d'une étape à changer : un champ absent reste tel quel. */
export interface ObjectiveChanges {
  title?: string;
  description?: string;
  why?: string;
  /** `null` : retirer l'échéance. */
  dueDate?: Date | null;
}

/**
 * Port de persistance des objectifs.
 *
 * Chaque méthode reçoit le propriétaire : un objectif qui ne lui appartient pas est introuvable
 * (`null`) et ne peut pas être écrasé (voir docs/adr/0002-acces-aux-donnees.md).
 */
export abstract class ObjectiveRepository {
  /**
   * Enregistrer l'objectif, ses pas et tout son sous-arbre chargé.
   * Rend `false` si l'enregistrement n'a pas abouti.
   */
  abstract save(objective: Objective, ownerId: string): Promise<boolean>;

  /**
   * Insérer un objectif principal, ou une étape sous son `parentId` : une seule ligne, sans les pas
   * ni les étapes que porterait l'entité donnée. Rend l'élément tel qu'il est enregistré.
   * Lève `ObjectiveNotFoundError` si le porteur n'existe pas (ou plus) pour ce propriétaire,
   * `FailToSaveObjectiveError` si l'écriture n'aboutit pas.
   */
  abstract insert(objective: Objective, ownerId: string): Promise<Objective>;

  /**
   * Changer les champs donnés d'un objectif ou d'une étape, et eux seuls, en une écriture sur sa
   * ligne (ADR 0011). Rend l'élément tel qu'il est enregistré ensuite, sans ses enfants, ou `null`
   * s'il est introuvable pour ce propriétaire : rien n'est créé. Sans aucun champ, rend l'élément
   * tel quel. Une panne lève une erreur.
   */
  abstract updateFields(id: string, changes: ObjectiveChanges, ownerId: string): Promise<Objective | null>;

  /** Charger l'objectif avec tout son sous-arbre (étapes et pas). */
  abstract findById(id: string, ownerId: string): Promise<Objective | null>;

  /** Charger l'objectif (ou l'étape) qui porte ce pas, avec ses pas directs. */
  abstract findObjectiveWithASpecificTaskId(taskId: string, ownerId: string): Promise<Objective | null>;

  /**
   * L'id de l'objectif principal de l'arbre qui contient cet élément : un objectif principal (lui-même),
   * une étape à n'importe quel niveau ou un pas.
   * `null` si l'élément est introuvable pour ce propriétaire ; une panne lève une erreur.
   */
  abstract findMainObjectiveId(elementId: string, ownerId: string): Promise<string | null>;

  /**
   * Supprimer l'objectif ou l'étape avec tout ce qui en dépend : ses étapes, leurs pas et, pour un
   * objectif principal, sa conversation.
   * Rend `false` si rien n'a été supprimé (introuvable pour ce propriétaire) ; une panne lève une erreur.
   */
  abstract delete(id: string, ownerId: string): Promise<boolean>;
}

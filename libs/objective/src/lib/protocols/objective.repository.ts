import { Objective } from '../models/objective';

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

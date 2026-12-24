/** Ce qu'une personne peut demander à faire sur un objectif. */
export type ObjectivePermission = 'can_view_participants';

/**
 * L'accès aux objectifs : qui participe à un objectif, et ce que chacun peut y faire.
 *
 * Un mécanisme du système, comme `AkariAccess` : le métier n'en sait rien. Un refus est une réponse
 * (`false`), pas une erreur ; seule une panne est lancée, et l'accès reste alors fermé.
 */
export abstract class ObjectiveAccess {
  /** Cette personne a-t-elle cette permission sur cet objectif, maintenant ? */
  abstract allows(personId: string, permission: ObjectivePermission, objectiveId: string): Promise<boolean>;

  /** Les ids des personnes qui participent à cet objectif : son propriétaire, seul pour l'instant. */
  abstract participants(objectiveId: string): Promise<string[]>;
}

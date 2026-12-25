/** Une ressource dont l'accès se vérifie : son type dans le modèle d'autorisation, et son id. */
export interface Resource {
  type: string;
  id: string;
}

/** Cette personne a-t-elle cette relation avec cette ressource ? */
export interface CheckRequest {
  userId: string;
  /** Pour vérifier un accès, une permission du modèle (`can_…`), jamais une relation enregistrée (`owner`). */
  relation: string;
  resource: Resource;
}

/** La même question sans la personne : qui a cette relation avec cette ressource ? */
export type ListUsersRequest = Omit<CheckRequest, 'userId'>;

/**
 * Le système d'autorisation, un mécanisme transversal comme le bus d'événements : il ne connaît ni objectif,
 * ni conversation, seulement des ressources. Les règles sont dans son modèle (`libs/openfga/model.fga`).
 *
 * Un refus est une réponse (`false`), pas une erreur ; seule une panne est lancée, et l'accès reste alors fermé.
 */
export abstract class Authorization {
  abstract check(request: CheckRequest): Promise<boolean>;

  /** Les ids des personnes qui ont cette relation avec cette ressource. */
  abstract listUsers(request: ListUsersRequest): Promise<string[]>;
}

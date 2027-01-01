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

/** Un fait, à enregistrer ou à effacer : cette personne a cette relation avec cette ressource. */
export interface Relationship {
  userId: string;
  /** Une relation enregistrée du modèle (`owner`), jamais une permission (`can_…`) : celles-ci s'en déduisent. */
  relation: string;
  resource: Resource;
}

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

  /** Enregistrer une relation. L'enregistrer de nouveau ne change rien ; une panne lève une erreur. */
  abstract writeRelationship(relationship: Relationship): Promise<void>;

  /** Effacer une relation enregistrée. En effacer une qui n'existe pas ne change rien ; une panne lève une erreur. */
  abstract deleteRelationship(relationship: Relationship): Promise<void>;

  /** Effacer plusieurs relations en une seule écriture : un remplacement simultané passe avant ou après, jamais entre. */
  abstract deleteRelationships(relationships: Relationship[]): Promise<void>;

  /**
   * Remplacer une relation enregistrée par une autre, pour la même personne et la même ressource, en une seule
   * écriture. Rend `false`, sans rien écrire, si la relation à remplacer n'existe pas ; une panne lève une erreur.
   */
  abstract replaceRelationship(relationship: Relationship, newRelation: string): Promise<boolean>;
}

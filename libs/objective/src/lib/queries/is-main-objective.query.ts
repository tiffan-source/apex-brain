export type IsMainObjectiveQueryInput = {
  objectiveId: string;
  /** La personne qui demande : l'objectif d'une autre est introuvable. */
  ownerId: string;
};

/** Cet id est-il celui d'un objectif principal de cette personne ? `false` pour une étape ou un inconnu. */
export abstract class IsMainObjectiveQuery {
  abstract execute(input: IsMainObjectiveQueryInput): Promise<boolean>;
}

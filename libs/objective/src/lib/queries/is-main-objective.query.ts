export type IsMainObjectiveQueryInput = { objectiveId: string };

/**
 * Cet id est-il celui d'un objectif principal ? `false` pour une étape ou un inconnu. Elle ne dit pas à qui
 * il est : que la personne y ait droit se vérifie avant, auprès d'OpenFGA.
 */
export abstract class IsMainObjectiveQuery {
  abstract execute(input: IsMainObjectiveQueryInput): Promise<boolean>;
}

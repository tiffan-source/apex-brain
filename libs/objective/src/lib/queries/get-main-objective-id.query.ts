/** Un objectif (ou une étape), ou un pas : l'élément dont on cherche l'arbre. */
export type GetMainObjectiveIdQueryInput = { type: 'objective' | 'task'; id: string };

/**
 * L'id de l'objectif principal de l'arbre qui porte cet élément (lui-même pour un objectif principal), ou `null`
 * si l'élément n'existe pas. Une panne lève une erreur.
 *
 * Elle ne dit pas à qui est l'arbre : elle sert à poser la question de l'accès, qui porte sur l'objectif principal
 * et vaut pour tout l'arbre. Son résultat ne se rend à personne avant la réponse d'OpenFGA.
 */
export abstract class GetMainObjectiveIdQuery {
  abstract execute(input: GetMainObjectiveIdQueryInput): Promise<string | null>;
}

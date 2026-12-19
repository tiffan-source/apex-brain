/** Où se trouve un élément : l'arbre qui le contient, et à qui est cet arbre. */
export type TreeLocation = {
  /** L'objectif principal de l'arbre : l'élément lui-même quand il est principal. */
  mainObjectiveId: string;
  /** Le propriétaire de l'arbre : la personne qui a créé l'objectif. Tout l'arbre est à lui. */
  ownerId: string;
};

/**
 * À qui est l'arbre d'un objectif, d'une étape ou d'un pas.
 *
 * Ce port ne filtre sur personne, puisqu'on lui demande justement à qui est l'arbre. Il ne rend rien
 * du contenu de l'arbre, et c'est `TreePlaces`, qui l'appelle, qui n'en dit rien à une personne qui
 * n'y a pas sa place. Aucun domaine ni aucun workflow ne peut l'importer (règle de lint) : il ne
 * sert qu'à l'entrée de l'API.
 */
export abstract class TreeLocator {
  /** L'arbre qui contient cet objectif, cette étape ou ce pas ; `null` si l'id ne désigne rien. */
  abstract locate(elementId: string): Promise<TreeLocation | null>;
}

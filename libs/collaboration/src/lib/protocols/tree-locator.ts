/** Ce qu'un id désigne dans un arbre : l'objectif principal, une de ses étapes, ou un pas. */
export type TreeElementKind = 'main-objective' | 'stage' | 'step';

/** Où se trouve un élément : l'arbre qui le contient, et à qui est cet arbre. */
export type TreeLocation = {
  kind: TreeElementKind;
  /** L'objectif principal de l'arbre : l'élément lui-même quand il est principal. */
  mainObjectiveId: string;
  /** Le titre de cet objectif principal : ce qu'un invité en voit. */
  mainObjectiveTitle: string;
  /** Le propriétaire de l'arbre : la personne qui a créé l'objectif. Tout l'arbre est à lui. */
  ownerId: string;
};

/**
 * Ce que la collaboration doit savoir d'un objectif, sans connaître le domaine qui le porte : à qui
 * il est, son titre, l'objectif principal de son arbre, s'il est lui-même principal.
 *
 * Ce port ne filtre sur personne, puisqu'on lui demande justement à qui est l'arbre : il ne rend
 * rien du contenu de l'arbre, et c'est à qui l'appelle de ne rien en dire à une personne qui n'y a
 * pas sa place (`TreePlaces`, les gestes du propriétaire).
 */
export abstract class TreeLocator {
  /** L'arbre qui contient cet objectif, cette étape ou ce pas ; `null` si l'id ne désigne rien. */
  abstract locate(elementId: string): Promise<TreeLocation | null>;
}

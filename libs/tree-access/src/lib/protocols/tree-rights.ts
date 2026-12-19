/**
 * Le droit qu'une personne a reçu sur un arbre qui n'est pas le sien : `read` pour le voir, `write`
 * pour y créer et y changer en plus. Aucun droit ne donne ce qui revient au propriétaire.
 */
export type TreeRight = 'read' | 'write';

/**
 * Les droits reçus sur un arbre. Ce mécanisme ne sait pas d'où ils viennent : aujourd'hui d'une
 * collaboration, que l'application lit dans son domaine et branche ici.
 */
export abstract class TreeRights {
  /**
   * Le droit de cette personne sur l'arbre de cet objectif principal ; `null` si elle n'y en a reçu
   * aucun. Relu à chaque demande : un droit changé ou retiré compte aussitôt.
   */
  abstract rightOf(personId: string, mainObjectiveId: string): Promise<TreeRight | null>;
}

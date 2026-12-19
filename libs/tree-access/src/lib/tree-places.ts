import { TreeLocator } from './protocols/tree-locator';
import { TreeRight, TreeRights } from './protocols/tree-rights';

/**
 * La place d'une personne sur un arbre : son propriétaire, quelqu'un qui y a reçu un droit (`write`
 * ou `read`), ou personne. Avec le propriétaire et l'objectif principal de l'arbre, sauf pour qui
 * n'y a aucune place : on ne lui dit rien de l'arbre, pas même qu'il existe.
 */
export type TreePlace =
  { type: 'owner' | TreeRight; ownerId: string; mainObjectiveId: string } | { type: 'none' };

/**
 * Ce qu'un geste exige de la personne sur l'arbre qu'il vise : `read` (le voir), `write` (y créer ou
 * y changer) ou `owner` (ce que le propriétaire reste seul à faire : effacer, inviter, annuler une
 * invitation, changer un droit, retirer un collaborateur).
 */
export type TreeRequirement = 'read' | 'write' | 'owner';

const NO_PLACE: TreePlace = { type: 'none' };

/**
 * Dire quelle place une personne a sur l'arbre qui contient un objectif, une étape ou un pas.
 *
 * Un mécanisme du système, comme les droits d'Akari, et non un cas d'usage : la personne ne fait
 * rien ici, l'entrée de l'API demande sa place avant d'appeler une commande. La place est une valeur
 * rendue telle quelle, jamais une erreur ; seule une panne de lecture est lancée. Elle est relue à
 * chaque demande : un droit changé ou retiré compte dès la requête suivante.
 *
 * Il croise ce que deux domaines savent, sans en importer aucun : à qui est l'arbre (`TreeLocator`),
 * et le droit que la personne y a reçu (`TreeRights`).
 */
export class TreePlaces {
  constructor(
    private readonly trees: TreeLocator,
    private readonly rights: TreeRights,
  ) {}

  /** La place de cette personne sur l'arbre de cet objectif, de cette étape ou de ce pas. */
  async of(personId: string, elementId: string): Promise<TreePlace> {
    const tree = await this.trees.locate(elementId);
    if (!tree) return NO_PLACE;

    const { ownerId, mainObjectiveId } = tree;
    if (ownerId === personId) return { type: 'owner', ownerId, mainObjectiveId };

    // Un droit vaut pour tout l'arbre : il est toujours tenu sur l'objectif principal.
    const right = await this.rights.rightOf(personId, mainObjectiveId);
    return right ? { type: right, ownerId, mainObjectiveId } : NO_PLACE;
  }
}

/** Le droit reçu couvre-t-il ce que le geste exige ? Jamais ce qui revient au propriétaire. */
export function rightCovers(right: TreeRight, requires: TreeRequirement): boolean {
  switch (requires) {
    case 'read':
      return true;
    case 'write':
      return right === 'write';
    case 'owner':
      return false;
  }
}

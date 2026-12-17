import { CollaborationRepository } from './protocols/collaboration.repository';
import { TreeLocator } from './protocols/tree-locator';

/**
 * La place d'une personne sur un arbre : son propriétaire, un collaborateur avec son droit
 * (`write` ou `read`), ou personne. Avec le propriétaire et l'objectif principal de l'arbre, sauf
 * pour qui n'y a aucune place : on ne lui dit rien de l'arbre, pas même qu'il existe.
 */
export type TreePlace =
  { type: 'owner' | 'write' | 'read'; ownerId: string; mainObjectiveId: string } | { type: 'none' };

const NO_PLACE: TreePlace = { type: 'none' };

/**
 * Dire quelle place une personne a sur l'arbre qui contient un objectif, une étape ou un pas.
 *
 * Un mécanisme du système, comme les droits d'Akari, et non un cas d'usage : la personne ne fait
 * rien ici, l'entrée de l'API demande sa place avant d'appeler une commande. La place est une valeur
 * rendue telle quelle, jamais une erreur ; seule une panne de lecture est lancée. Elle est relue à
 * chaque demande : un droit changé ou retiré compte dès la requête suivante.
 */
export class TreePlaces {
  constructor(
    private readonly trees: TreeLocator,
    private readonly collaborations: CollaborationRepository,
  ) {}

  /** La place de cette personne sur l'arbre de cet objectif, de cette étape ou de ce pas. */
  async of(personId: string, elementId: string): Promise<TreePlace> {
    const tree = await this.trees.locate(elementId);
    if (!tree) return NO_PLACE;

    const { ownerId, mainObjectiveId } = tree;
    if (ownerId === personId) return { type: 'owner', ownerId, mainObjectiveId };

    // Une collaboration vaut pour tout l'arbre : elle est toujours tenue sur l'objectif principal.
    const collaboration = await this.collaborations.findCollaboration(mainObjectiveId, personId);
    return collaboration ? { type: collaboration.right, ownerId, mainObjectiveId } : NO_PLACE;
  }
}

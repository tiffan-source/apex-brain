/**
 * Le droit d'un collaborateur, valable sur tout l'arbre de l'objectif partagé : `read` pour le voir,
 * `write` pour y créer et y changer en plus. Aucun droit ne permet d'effacer : cela reste au
 * propriétaire.
 */
export const COLLABORATION_RIGHTS = ['read', 'write'] as const;

export type CollaborationRight = (typeof COLLABORATION_RIGHTS)[number];

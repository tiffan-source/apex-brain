/**
 * Les objectifs principaux supprimés dont il reste à effacer ce qui vit hors de la base
 * (docs/adr/0018-nettoyage-en-arriere-plan-des-objectifs-supprimes.md). La base les note elle-même, dans la
 * transaction de la suppression : rien ne les ajoute ici.
 *
 * Aucun `ownerId` : c'est le serveur qui nettoie, jamais une personne. Une route ne doit pas s'en servir.
 */
export abstract class DeletedObjectives {
  /** Les ids à nettoyer, le plus ancien d'abord. Peut n'en rendre qu'une partie, s'ils sont nombreux. */
  abstract findAll(): Promise<string[]>;

  /** Le nettoyage de cet objectif est terminé. Le dire deux fois ne change rien. */
  abstract remove(objectiveId: string): Promise<void>;
}

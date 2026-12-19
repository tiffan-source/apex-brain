import { Module } from '@nestjs/common';
import { CollaborationRepository } from '@org/collaboration';
import { TreeLocator, TreePlaces, TreeRights } from '@org/tree-access';
import { CollaborationTreeRights } from './collaboration-tree-rights';

/**
 * La place d'une personne sur un arbre (`libs/tree-access`), assemblée sur ce que deux domaines
 * savent sans se connaître : à qui est l'arbre (`TreeLocator`, fourni par les adaptateurs), et le
 * droit que la personne y a reçu (`TreeRights`, lu ici dans le dépôt de la collaboration).
 *
 * `TreePlaces` est exporté pour la garde globale `TreeAccessGuard`, qui vérifie le droit d'un
 * collaborateur à l'entrée de toute route qui déclare `@TreeAccess`.
 */
@Module({
  providers: [
    {
      provide: TreeRights,
      useFactory: (collaborations: CollaborationRepository) => new CollaborationTreeRights(collaborations),
      inject: [CollaborationRepository],
    },
    {
      provide: TreePlaces,
      useFactory: (trees: TreeLocator, rights: TreeRights) => new TreePlaces(trees, rights),
      inject: [TreeLocator, TreeRights],
    },
  ],
  exports: [TreePlaces],
})
export class TreeAccessModule {}

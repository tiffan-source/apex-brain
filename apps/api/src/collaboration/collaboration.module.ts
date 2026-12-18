import { Module } from '@nestjs/common';
import { IdGenerator } from '@org/chore';
import {
  AccountLookup,
  AcceptInvitationUsecase,
  CancelInvitationUsecase,
  ChangeCollaboratorRightUsecase,
  CollaborationRepository,
  DeclineInvitationUsecase,
  EmailSender,
  InvitationEmailComposer,
  InviteCollaboratorUsecase,
  LeaveObjectiveUsecase,
  RemoveCollaboratorUsecase,
  TreeLocator,
  TreePlaces,
} from '@org/collaboration';
import { CollaborationBffController } from './collaboration-bff.controller';
import { InvitationsController, ObjectiveCollaborationController } from './collaboration.controller';

/**
 * La collaboration sur un objectif : ses sept gestes, ses trois lectures BFF et la place d'une
 * personne sur un arbre, assemblés sur ses ports (fournis par les adaptateurs).
 *
 * `TreePlaces` est exporté pour la garde globale `TreeAccessGuard`, qui vérifie le droit d'un
 * collaborateur à l'entrée de toute route qui déclare `@TreeAccess`.
 */
@Module({
  controllers: [ObjectiveCollaborationController, InvitationsController, CollaborationBffController],
  providers: [
    {
      provide: TreePlaces,
      useFactory: (trees: TreeLocator, repository: CollaborationRepository) =>
        new TreePlaces(trees, repository),
      inject: [TreeLocator, CollaborationRepository],
    },
    {
      provide: InviteCollaboratorUsecase,
      useFactory: (
        trees: TreeLocator,
        repository: CollaborationRepository,
        accounts: AccountLookup,
        emailComposer: InvitationEmailComposer,
        emailSender: EmailSender,
        ids: IdGenerator,
      ) => new InviteCollaboratorUsecase(trees, repository, accounts, emailComposer, emailSender, ids),
      inject: [
        TreeLocator,
        CollaborationRepository,
        AccountLookup,
        InvitationEmailComposer,
        EmailSender,
        IdGenerator,
      ],
    },
    {
      provide: CancelInvitationUsecase,
      useFactory: (trees: TreeLocator, repository: CollaborationRepository) =>
        new CancelInvitationUsecase(trees, repository),
      inject: [TreeLocator, CollaborationRepository],
    },
    {
      provide: ChangeCollaboratorRightUsecase,
      useFactory: (trees: TreeLocator, repository: CollaborationRepository) =>
        new ChangeCollaboratorRightUsecase(trees, repository),
      inject: [TreeLocator, CollaborationRepository],
    },
    {
      provide: RemoveCollaboratorUsecase,
      useFactory: (trees: TreeLocator, repository: CollaborationRepository) =>
        new RemoveCollaboratorUsecase(trees, repository),
      inject: [TreeLocator, CollaborationRepository],
    },
    {
      provide: LeaveObjectiveUsecase,
      useFactory: (trees: TreeLocator, repository: CollaborationRepository) =>
        new LeaveObjectiveUsecase(trees, repository),
      inject: [TreeLocator, CollaborationRepository],
    },
    {
      provide: AcceptInvitationUsecase,
      useFactory: (repository: CollaborationRepository) => new AcceptInvitationUsecase(repository),
      inject: [CollaborationRepository],
    },
    {
      provide: DeclineInvitationUsecase,
      useFactory: (repository: CollaborationRepository) => new DeclineInvitationUsecase(repository),
      inject: [CollaborationRepository],
    },
  ],
  exports: [TreePlaces],
})
export class CollaborationModule {}

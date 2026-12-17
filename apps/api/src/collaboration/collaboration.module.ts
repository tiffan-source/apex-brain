import { Module } from '@nestjs/common';
import { IdGenerator } from '@org/chore';
import {
  AcceptInvitationUsecase,
  CancelInvitationUsecase,
  ChangeCollaboratorRightUsecase,
  CollaborationRepository,
  DeclineInvitationUsecase,
  InvitationMailer,
  InviteCollaboratorUsecase,
  LeaveObjectiveUsecase,
  PeopleDirectory,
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
        people: PeopleDirectory,
        mailer: InvitationMailer,
        ids: IdGenerator,
      ) => new InviteCollaboratorUsecase(trees, repository, people, mailer, ids),
      inject: [TreeLocator, CollaborationRepository, PeopleDirectory, InvitationMailer, IdGenerator],
    },
    {
      provide: CancelInvitationUsecase,
      useFactory: (trees: TreeLocator, repository: CollaborationRepository) =>
        new CancelInvitationUsecase(trees, repository),
      inject: [TreeLocator, CollaborationRepository],
    },
    {
      provide: ChangeCollaboratorRightUsecase,
      useFactory: (trees: TreeLocator, repository: CollaborationRepository, people: PeopleDirectory) =>
        new ChangeCollaboratorRightUsecase(trees, repository, people),
      inject: [TreeLocator, CollaborationRepository, PeopleDirectory],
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
      useFactory: (repository: CollaborationRepository, people: PeopleDirectory) =>
        new AcceptInvitationUsecase(repository, people),
      inject: [CollaborationRepository, PeopleDirectory],
    },
    {
      provide: DeclineInvitationUsecase,
      useFactory: (repository: CollaborationRepository, people: PeopleDirectory) =>
        new DeclineInvitationUsecase(repository, people),
      inject: [CollaborationRepository, PeopleDirectory],
    },
  ],
  exports: [TreePlaces],
})
export class CollaborationModule {}

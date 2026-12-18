import type { OnApplicationShutdown } from '@nestjs/common';
import { Inject, Module } from '@nestjs/common';
import { IdGenerator } from '@org/chore';
import {
  AcceptInvitationUsecase,
  CancelInvitationUsecase,
  ChangeCollaboratorRightUsecase,
  CollaborationRepository,
  DeclineInvitationUsecase,
  LeaveObjectiveUsecase,
  RemoveCollaboratorUsecase,
  TreeLocator,
  TreePlaces,
} from '@org/collaboration';
import type { InvitationContext } from '@org/collaboration-invitation';
import {
  AccountLookup,
  EmailSender,
  InvitationEmailComposer,
  InviteCollaboratorWorkflow,
} from '@org/collaboration-invitation';
import { ObjectiveRepository } from '@org/objective';
import { InMemoryWorkflowStateStore } from '@org/workflow-runtime';
import { nestWorkflowLogger } from '../workflows/nest-workflow-logger';
import { CollaborationBffController } from './collaboration-bff.controller';
import { InvitationsController, ObjectiveCollaborationController } from './collaboration.controller';

/**
 * La collaboration sur un objectif : ses sept gestes, ses trois lectures BFF et la place d'une
 * personne sur un arbre, assemblés sur leurs ports (fournis par les adaptateurs).
 *
 * Six gestes sont des cas d'usage du domaine. Inviter est un workflow : il enchaîne l'objectif, le
 * compte de l'adresse, la collaboration et l'e-mail. Sa machine et son runtime, il les bâtit lui-même
 * (`InviteCollaboratorWorkflow`) : rien de cela ne se câble ici.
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
      // Le workflow ne connaît ni rôles ni droits : qui peut inviter se décide à l'entrée de la route
      // (`@Roles`, `@TreeAccess`).
      provide: InviteCollaboratorWorkflow,
      useFactory: (
        objectives: ObjectiveRepository,
        collaborations: CollaborationRepository,
        accounts: AccountLookup,
        emailComposer: InvitationEmailComposer,
        emailSender: EmailSender,
        ids: IdGenerator,
      ) =>
        new InviteCollaboratorWorkflow({
          objectives,
          collaborations,
          accounts,
          emailComposer,
          emailSender,
          idGenerator: ids,
          // Une invitation ne vit que le temps de la requête qui attend son issue : après un redémarrage,
          // personne ne la reprendrait. Son état reste donc en mémoire, quel que soit le stockage de
          // l'assistant (`WORKFLOW_STATE_STORE`).
          workflowStates: new InMemoryWorkflowStateStore<InvitationContext>(),
          runtimeOptions: { logger: nestWorkflowLogger('Invitation') },
        }),
      inject: [
        ObjectiveRepository,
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
export class CollaborationModule implements OnApplicationShutdown {
  constructor(
    @Inject(InviteCollaboratorWorkflow) private readonly inviteCollaborator: InviteCollaboratorWorkflow,
  ) {}

  /**
   * Ce que le module doit au workflow qu'il héberge. Une instance finit avec son invitation et quitte
   * alors la mémoire : il n'y a rien à en libérer d'ici là, seulement à l'arrêter avec le serveur.
   */
  async onApplicationShutdown(): Promise<void> {
    await this.inviteCollaborator.shutdown();
  }
}

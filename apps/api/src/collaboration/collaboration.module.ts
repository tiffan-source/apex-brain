import type { OnApplicationShutdown, OnModuleInit } from '@nestjs/common';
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
} from '@org/collaboration';
import type { InvitationContext } from '@org/collaboration-invitation';
import {
  AccountLookup,
  EmailSender,
  InvitationEmailComposer,
  InviteCollaboratorWorkflow,
} from '@org/collaboration-invitation';
import { EventPublisher } from '@org/event-bus';
import { ObjectiveRepository } from '@org/objective';
import type { WorkflowStateStore } from '@org/workflow-runtime';
import { INVITATION_WORKFLOW_STATES } from '../adapters/ports';
import { nestWorkflowLogger } from '../workflows/nest-workflow-logger';
import { CollaborationBffController } from './collaboration-bff.controller';
import { InvitationsController, ObjectiveCollaborationController } from './collaboration.controller';
import { CollaborationEventHandlers } from './collaboration.event-handlers';

/**
 * Toutes les minutes, le workflow d'invitation libère ce qui peut quitter la mémoire : c'est aussi le
 * nouvel essai d'une invitation terminée dont l'état final n'a pas pu être sauvegardé.
 */
const EVICTION_INTERVAL_MS = 60_000;

/**
 * La collaboration sur un objectif : ses sept gestes et ses trois lectures BFF, assemblés sur leurs
 * ports (fournis par les adaptateurs).
 *
 * Six gestes sont des cas d'usage du domaine, qui ne dépendent que de son dépôt. Inviter est un
 * workflow : il enchaîne l'objectif, le compte de l'adresse, la collaboration et l'e-mail. Sa machine
 * et son runtime, il les bâtit lui-même (`InviteCollaboratorWorkflow`) : rien de cela ne se câble ici.
 * La route le déclenche sans attendre la fin de l'invitation ; son issue, il la publie, et l'API la
 * reçoit dans ses handlers (`CollaborationEventHandlers`).
 *
 * La place d'une personne sur un arbre n'est pas ici : c'est un mécanisme d'accès, assemblé dans
 * `TreeAccessModule`.
 */
@Module({
  controllers: [ObjectiveCollaborationController, InvitationsController, CollaborationBffController],
  providers: [
    CollaborationEventHandlers,
    {
      // Le workflow ne connaît ni rôles ni droits : qui peut inviter se décide à l'entrée de la route
      // (`@Roles`, `@TreeAccess`). Il ne connaît pas non plus ceux qui réagissent à ses invitations : il
      // publie ses événements.
      provide: InviteCollaboratorWorkflow,
      useFactory: (
        objectives: ObjectiveRepository,
        collaborations: CollaborationRepository,
        accounts: AccountLookup,
        emailComposer: InvitationEmailComposer,
        emailSender: EmailSender,
        ids: IdGenerator,
        states: WorkflowStateStore<InvitationContext>,
        eventPublisher: EventPublisher,
      ) =>
        new InviteCollaboratorWorkflow({
          objectives,
          collaborations,
          accounts,
          emailComposer,
          emailSender,
          idGenerator: ids,
          // L'état d'une invitation terminée reste dans ce stockage : la trace de la demande et de son
          // issue. Les adaptateurs le choisissent (`WORKFLOW_STATE_STORE`) : Firestore, ou la mémoire.
          workflowStates: states,
          eventPublisher,
          runtimeOptions: { logger: nestWorkflowLogger('Invitation') },
        }),
      inject: [
        ObjectiveRepository,
        CollaborationRepository,
        AccountLookup,
        InvitationEmailComposer,
        EmailSender,
        IdGenerator,
        INVITATION_WORKFLOW_STATES,
        EventPublisher,
      ],
    },
    {
      provide: CancelInvitationUsecase,
      useFactory: (repository: CollaborationRepository) => new CancelInvitationUsecase(repository),
      inject: [CollaborationRepository],
    },
    {
      provide: ChangeCollaboratorRightUsecase,
      useFactory: (repository: CollaborationRepository) => new ChangeCollaboratorRightUsecase(repository),
      inject: [CollaborationRepository],
    },
    {
      provide: RemoveCollaboratorUsecase,
      useFactory: (repository: CollaborationRepository) => new RemoveCollaboratorUsecase(repository),
      inject: [CollaborationRepository],
    },
    {
      provide: LeaveObjectiveUsecase,
      useFactory: (repository: CollaborationRepository) => new LeaveObjectiveUsecase(repository),
      inject: [CollaborationRepository],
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
})
export class CollaborationModule implements OnModuleInit, OnApplicationShutdown {
  private evictionTimer?: NodeJS.Timeout;

  constructor(
    @Inject(InviteCollaboratorWorkflow) private readonly inviteCollaborator: InviteCollaboratorWorkflow,
  ) {}

  /** Ce que tout module doit au workflow qu'il héberge : le laisser libérer sa mémoire, régulièrement. */
  onModuleInit(): void {
    this.evictionTimer = setInterval(() => void this.inviteCollaborator.evictIdle(), EVICTION_INTERVAL_MS);
    this.evictionTimer.unref();
  }

  /**
   * À l'arrêt, les sauvegardes en cours se terminent et les issues déjà annoncées sont publiées. Une
   * invitation encore en cours s'arrête là : personne ne l'attend, et elle n'est pas reprise.
   */
  async onApplicationShutdown(): Promise<void> {
    clearInterval(this.evictionTimer);
    await this.inviteCollaborator.shutdown();
  }
}

import type { OnApplicationShutdown } from '@nestjs/common';
import { Inject, Module } from '@nestjs/common';
import { IdGenerator } from '@org/chore';
import { EventPublisher } from '@org/event-bus';
import { InvitationRepository, InviteUsecase } from '@org/invitation';
import { IsMainObjectiveQuery } from '@org/objective';
import type { InviteToObjectiveWorkflowDependencies } from '@org/objective-invitation';
import { InvitationService, InviteToObjectiveWorkflow, ObjectiveService } from '@org/objective-invitation';
import { WorkflowStateStore } from '@org/workflow-runtime';
import { nestWorkflowLogger } from '../workflows/nest-workflow-logger';
import { ObjectiveInvitationController } from './objective-invitation.controller';
import { ObjectiveInvitationEventHandlers } from './objective-invitation.event-handlers';

/** Inviter sur un objectif (docs/adr/0016) : le workflow, construit avec ses dépendances. */
@Module({
  controllers: [ObjectiveInvitationController],
  providers: [
    ObjectiveInvitationEventHandlers,
    {
      provide: ObjectiveService,
      useFactory: (isMainObjective: IsMainObjectiveQuery) => new ObjectiveService(isMainObjective),
      inject: [IsMainObjectiveQuery],
    },
    {
      provide: InvitationService,
      useFactory: (invitations: InvitationRepository) =>
        new InvitationService(new InviteUsecase(invitations)),
      inject: [InvitationRepository],
    },
    {
      provide: InviteToObjectiveWorkflow,
      useFactory: (
        objectiveService: ObjectiveService,
        invitationService: InvitationService,
        idGenerator: IdGenerator,
        workflowStates: InviteToObjectiveWorkflowDependencies['workflowStates'],
        eventPublisher: EventPublisher,
      ) =>
        new InviteToObjectiveWorkflow({
          objectiveService,
          invitationService,
          idGenerator,
          workflowStates,
          eventPublisher,
          runtimeOptions: { logger: nestWorkflowLogger('ObjectiveInvitation') },
        }),
      inject: [ObjectiveService, InvitationService, IdGenerator, WorkflowStateStore, EventPublisher],
    },
  ],
})
export class ObjectiveInvitationModule implements OnApplicationShutdown {
  constructor(@Inject(InviteToObjectiveWorkflow) private readonly workflow: InviteToObjectiveWorkflow) {}

  /** Pas d'éviction à programmer, à la différence de l'assistant : une demande finie quitte seule la mémoire. */
  onApplicationShutdown(): Promise<void> {
    return this.workflow.shutdown();
  }
}

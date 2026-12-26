import type { OnApplicationShutdown } from '@nestjs/common';
import { Inject, Module } from '@nestjs/common';
import { IdGenerator } from '@org/chore';
import { EventPublisher } from '@org/event-bus';
import { InvitationRepository, InviteUsecase } from '@org/invitation';
import { ObjectiveRepository } from '@org/objective';
import type { InviteToObjectiveWorkflowDependencies } from '@org/objective-invitation';
import { InviteToObjectiveWorkflow } from '@org/objective-invitation';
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
      provide: InviteUsecase,
      useFactory: (repository: InvitationRepository) => new InviteUsecase(repository),
      inject: [InvitationRepository],
    },
    {
      provide: InviteToObjectiveWorkflow,
      useFactory: (
        objectives: ObjectiveRepository,
        invite: InviteUsecase,
        idGenerator: IdGenerator,
        workflowStates: InviteToObjectiveWorkflowDependencies['workflowStates'],
        eventPublisher: EventPublisher,
      ) =>
        new InviteToObjectiveWorkflow({
          objectives,
          invite,
          idGenerator,
          workflowStates,
          eventPublisher,
          runtimeOptions: { logger: nestWorkflowLogger('ObjectiveInvitation') },
        }),
      inject: [ObjectiveRepository, InviteUsecase, IdGenerator, WorkflowStateStore, EventPublisher],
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

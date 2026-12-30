import type { OnApplicationShutdown, OnModuleInit } from '@nestjs/common';
import { Inject, Module } from '@nestjs/common';
import { Authorization } from '@org/authorization';
import { IdGenerator } from '@org/chore';
import { EventPublisher } from '@org/event-bus';
import type { ObjectiveCollaborationWorkflowDependencies } from '@org/objective-collaboration';
import { CollaborationService, ObjectiveCollaborationWorkflow } from '@org/objective-collaboration';
import { WorkflowStateStore } from '@org/workflow-runtime';
import { nestWorkflowLogger } from '../workflows/nest-workflow-logger';
import { ObjectiveCollaborationController } from './objective-collaboration.controller';
import { ObjectiveCollaborationEventHandlers } from './objective-collaboration.event-handlers';

/** À quelle fréquence libérer la mémoire des instances qu'une erreur inattendue aurait laissées. */
const EVICTION_INTERVAL_MS = 5 * 60_000;

/** Ce que devient une collaboration à un objectif (docs/adr/0017) : le workflow, construit avec ses dépendances. */
@Module({
  controllers: [ObjectiveCollaborationController],
  providers: [
    ObjectiveCollaborationEventHandlers,
    {
      provide: CollaborationService,
      useFactory: (authorization: Authorization) => new CollaborationService(authorization),
      inject: [Authorization],
    },
    {
      provide: ObjectiveCollaborationWorkflow,
      useFactory: (
        collaborationService: CollaborationService,
        idGenerator: IdGenerator,
        workflowStates: ObjectiveCollaborationWorkflowDependencies['workflowStates'],
        eventPublisher: EventPublisher,
      ) =>
        new ObjectiveCollaborationWorkflow({
          collaborationService,
          idGenerator,
          workflowStates,
          eventPublisher,
          runtimeOptions: { logger: nestWorkflowLogger('ObjectiveCollaboration') },
        }),
      inject: [CollaborationService, IdGenerator, WorkflowStateStore, EventPublisher],
    },
  ],
})
export class ObjectiveCollaborationModule implements OnModuleInit, OnApplicationShutdown {
  private evictionTimer?: NodeJS.Timeout;

  constructor(
    @Inject(ObjectiveCollaborationWorkflow) private readonly workflow: ObjectiveCollaborationWorkflow,
  ) {}

  onModuleInit(): void {
    this.evictionTimer = setInterval(() => void this.workflow.evictIdle(), EVICTION_INTERVAL_MS);
    this.evictionTimer.unref();
  }

  async onApplicationShutdown(): Promise<void> {
    clearInterval(this.evictionTimer);
    await this.workflow.shutdown();
  }
}

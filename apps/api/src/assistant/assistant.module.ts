import type { OnApplicationShutdown, OnModuleInit } from '@nestjs/common';
import { Inject, Logger, Module } from '@nestjs/common';
import { InteractiveAIProvider } from '@org/ai';
import { AkariAccess, AkariRuleSource, AkariUsageJournal, Clock } from '@org/akari-access';
import type { WorkflowContext } from '@org/ai-assistant';
import {
  AIService,
  AkariSystemContextProvider,
  ChatService,
  CreateSubObjectiveTool,
  CreateTaskTool,
  GetObjectiveTreeTool,
  SendMessageToAIWorkflow,
  SystemContextProvider,
  ToolExecutor,
  ToolPolicy,
  ToolRegistry,
} from '@org/ai-assistant';
import { AddMessageCommand, GetConversationsQuery } from '@org/chat';
import { IdGenerator } from '@org/chore';
import { EventPublisher } from '@org/event-bus';
import { ObjectiveInternalService, ObjectiveRepository, TaskRepository } from '@org/objective';
import type { WorkflowLogger } from '@org/workflow-runtime';
import { WorkflowStateStore } from '@org/workflow-runtime';
import type { Environment } from '../config/environment';
import { APP_ENVIRONMENT } from '../config/environment';
import { AkariQuotaGuard } from './akari-quota.guard';
import { AssistantEventStream } from './assistant-event-stream';
import { AssistantController } from './assistant.controller';
import { AssistantEventHandlers } from './assistant.event-handlers';

/** Toutes les minutes, les workflows au repos depuis trop longtemps quittent la mémoire. */
const EVICTION_INTERVAL_MS = 60_000;

const nestLogger = new Logger('Assistant');

/** Les journaux du workflow, dans ceux de Nest. */
const assistantLogger: WorkflowLogger = {
  error: (message, error) =>
    error === undefined
      ? nestLogger.error(message)
      : nestLogger.error(message, error instanceof Error ? error.stack : String(error)),
  warn: (message) => nestLogger.warn(message),
};

/**
 * L'assistant : son workflow, construit avec ses dépendances. La machine, sa définition et son runtime, le
 * workflow les bâtit lui-même (`SendMessageToAIWorkflow`) : rien de cela ne se câble ici.
 */
@Module({
  controllers: [AssistantController],
  providers: [
    {
      provide: AkariAccess,
      useFactory: (rules: AkariRuleSource, journal: AkariUsageJournal, clock: Clock) =>
        new AkariAccess(rules, journal, clock),
      inject: [AkariRuleSource, AkariUsageJournal, Clock],
    },
    AkariQuotaGuard,
    AssistantEventHandlers,
    AssistantEventStream,
    {
      provide: ObjectiveInternalService,
      useFactory: (objectives: ObjectiveRepository, tasks: TaskRepository, ids: IdGenerator) =>
        new ObjectiveInternalService(objectives, tasks, ids),
      inject: [ObjectiveRepository, TaskRepository, IdGenerator],
    },
    { provide: SystemContextProvider, useFactory: () => new AkariSystemContextProvider() },
    {
      provide: ToolRegistry,
      useFactory: (objectives: ObjectiveInternalService) =>
        new ToolRegistry([
          new GetObjectiveTreeTool(objectives),
          new CreateSubObjectiveTool(objectives),
          new CreateTaskTool(objectives),
        ]),
      inject: [ObjectiveInternalService],
    },
    {
      provide: ChatService,
      useFactory: (query: GetConversationsQuery, addMessage: AddMessageCommand) =>
        new ChatService(query, addMessage),
      inject: [GetConversationsQuery, AddMessageCommand],
    },
    {
      // Le workflow ne connaît ni rôles, ni quotas, ni ceux qui réagissent à ses tours (ADR 0004, 0008,
      // 0010) : il publie ses événements, l'API les reçoit dans ses handlers (`AssistantEventHandlers`).
      provide: SendMessageToAIWorkflow,
      useFactory: (
        environment: Environment,
        chat: ChatService,
        ai: InteractiveAIProvider,
        registry: ToolRegistry,
        systemContext: SystemContextProvider,
        ids: IdGenerator,
        states: WorkflowStateStore<WorkflowContext>,
        eventPublisher: EventPublisher,
      ) =>
        new SendMessageToAIWorkflow({
          chatService: chat,
          aiService: new AIService(ai),
          toolRegistry: registry,
          toolExecutor: new ToolExecutor(registry),
          toolPolicy: new ToolPolicy(registry),
          systemContextProvider: systemContext,
          idGenerator: ids,
          workflowStates: states,
          eventPublisher,
          runtimeOptions: {
            idleTimeoutMs: environment.ASSISTANT_IDLE_TIMEOUT_MINUTES * 60_000,
            logger: assistantLogger,
          },
        }),
      inject: [
        APP_ENVIRONMENT,
        ChatService,
        InteractiveAIProvider,
        ToolRegistry,
        SystemContextProvider,
        IdGenerator,
        WorkflowStateStore,
        EventPublisher,
      ],
    },
  ],
  exports: [SendMessageToAIWorkflow],
})
export class AssistantModule implements OnModuleInit, OnApplicationShutdown {
  private evictionTimer?: NodeJS.Timeout;

  constructor(@Inject(SendMessageToAIWorkflow) private readonly workflow: SendMessageToAIWorkflow) {}

  onModuleInit(): void {
    this.evictionTimer = setInterval(() => void this.workflow.evictIdle(), EVICTION_INTERVAL_MS);
    this.evictionTimer.unref();
  }

  /** À l'arrêt, les sauvegardes en cours se terminent : un tour interrompu reprendra au démarrage suivant. */
  async onApplicationShutdown(): Promise<void> {
    clearInterval(this.evictionTimer);
    await this.workflow.shutdown();
  }
}

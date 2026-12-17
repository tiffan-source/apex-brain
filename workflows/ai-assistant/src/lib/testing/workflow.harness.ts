import { ScriptedAIProvider } from '@org/ai/testing';
import { createInMemoryChatInfrastructure } from '@org/chat/testing';
import { SequentialIdGenerator } from '@org/chore/testing';
import { ObjectiveInternalService } from '@org/objective';
import { BusEvent, EventPublisher } from '@org/event-bus';
import { createInMemoryObjectiveInfrastructure, seedObjective } from '@org/objective/testing';
import { InMemoryWorkflowStateStore, WorkflowLogger, WorkflowRuntimeOptions } from '@org/workflow-runtime';
import { AIService } from '../ai/ai.service';
import { ChatService } from '../chat/chat.service';
import { AkariSystemContextProvider } from '../context/system-context.provider';
import { CreateSubObjectiveTool } from '../tools/create-sub-objective.tool';
import { CreateTaskTool } from '../tools/create-task.tool';
import { GetObjectiveTreeTool } from '../tools/get-objective-tree.tool';
import { ToolExecutor } from '../tools/tool-executor';
import { ToolPolicy } from '../tools/tool-policy';
import { ToolRegistry } from '../tools/tool-registry';
import { WorkflowContext, WorkflowStateValue } from '../model/workflow.model';
import {
  SendMessageToAIWorkflow,
  SendMessageToAIWorkflowDependencies,
} from '../workflow/send-message-to-ai.workflow';
import { WorkflowStateView, WorkflowStatus } from '../workflow/workflow-state.view';

export const silentLogger: WorkflowLogger & { errors: unknown[] } = {
  errors: [],
  error(_message, error) {
    this.errors.push(error);
  },
  warn() {
    /* rien */
  },
};

/**
 * Un workflow complet branché sur des doublures en mémoire : Alice possède l'objectif `o1`
 * (avec sa conversation), Mallory possède `m1`. Le workflow est construit comme dans l'API : il reçoit
 * ses dépendances, et bâtit lui-même sa machine et son runtime.
 */
export function createWorkflowHarness(options: WorkflowRuntimeOptions = {}) {
  const objectives = createInMemoryObjectiveInfrastructure();
  const chat = createInMemoryChatInfrastructure();
  const ai = new ScriptedAIProvider();

  seedObjective(objectives.db, { id: 'o1', ownerId: 'alice', title: 'Courir un marathon' });
  seedObjective(objectives.db, { id: 'm1', ownerId: 'mallory', title: 'Objectif de Mallory' });
  chat.db.createConversation('o1', 'alice');
  chat.db.createConversation('m1', 'mallory');

  const objectiveService = new ObjectiveInternalService(
    objectives.objectiveRepository,
    objectives.taskRepository,
    new SequentialIdGenerator('created'),
  );
  const toolRegistry = new ToolRegistry([
    new GetObjectiveTreeTool(objectiveService),
    new CreateSubObjectiveTool(objectiveService),
    new CreateTaskTool(objectiveService),
  ]);
  const workflowStates = new InMemoryWorkflowStateStore<WorkflowContext, WorkflowStateValue>();
  /** Tout ce que l'assistant a publié, dans l'ordre. */
  const events: BusEvent[] = [];
  /** Où l'assistant publie : une doublure qui garde ce qu'elle reçoit (un test peut l'espionner). */
  const eventPublisher: EventPublisher = { publish: async (event) => void events.push(event) };
  const workflows: SendMessageToAIWorkflow[] = [];

  /** Les dépendances du workflow. Un test peut en changer une (l'horloge…) avant `restart`. */
  const deps: SendMessageToAIWorkflowDependencies = {
    chatService: new ChatService(chat.getConversationsQuery, chat.addMessageCommand),
    aiService: new AIService(ai),
    toolRegistry,
    toolExecutor: new ToolExecutor(toolRegistry),
    toolPolicy: new ToolPolicy(toolRegistry),
    systemContextProvider: new AkariSystemContextProvider(),
    idGenerator: new SequentialIdGenerator('message'),
    workflowStates,
    eventPublisher,
  };

  const build = (overrides: WorkflowRuntimeOptions = {}) => {
    const workflow = new SendMessageToAIWorkflow({
      ...deps,
      runtimeOptions: { logger: silentLogger, ...options, ...overrides },
    });
    workflows.push(workflow);
    return workflow;
  };

  return {
    workflow: build(),
    /** Un autre processus sur le même stockage (un redémarrage du serveur). */
    restart: build,
    deps,
    ai,
    chat,
    objectives,
    workflowStates,
    eventPublisher,
    events,
    /** Attendre que les sauvegardes soient faites et leurs événements publiés. */
    settle: async () => {
      for (const workflow of workflows) await workflow.idle();
    },
  };
}

/** Interroger le workflow jusqu'à ce qu'il atteigne ce statut (comme le client, chaque seconde, en accéléré). */
export async function waitForStatus(
  workflow: SendMessageToAIWorkflow,
  status: WorkflowStatus,
  objectiveId = 'o1',
  ownerId = 'alice',
  timeoutMs = 2000,
): Promise<WorkflowStateView> {
  const deadline = Date.now() + timeoutMs;

  for (;;) {
    const result = await workflow.getState(objectiveId, ownerId);
    if (result.success && result.data.status === status) return result.data;
    if (Date.now() > deadline) {
      throw new Error(`Le workflow n'atteint pas « ${status} » : ${JSON.stringify(result)}`);
    }
    await new Promise((resolve) => setTimeout(resolve, 2));
  }
}

import { ConversationNotFoundError } from '@org/chat';
import { IdGenerator, Result, runWithResult } from '@org/chore';
import type { EventPublisher } from '@org/event-bus';
import type {
  StoredWorkflowState,
  WorkflowAnnouncement,
  WorkflowInstance,
  WorkflowRuntimeOptions,
} from '@org/workflow-runtime';
import { ApplicationWorkflow, WorkflowRuntime, WorkflowStateStore } from '@org/workflow-runtime';
import type { SnapshotFrom } from 'xstate';
import { SystemContextProvider } from '../context/system-context.provider';
import { NoPendingPermissionError } from '../errors/no-pending-permission.error';
import { WorkflowBusyError } from '../errors/workflow-busy.error';
import { AI_ASSISTANT_EVENTS, AI_ASSISTANT_WORKFLOW, AssistantEvent } from '../events/assistant-events';
import { WORKFLOW_READY_FOR_NEW_MESSAGE, WorkflowContext, WorkflowStateValue } from '../model/workflow.model';
import { IAIActor, IChatActor, IToolExecutionPolicy, IToolExecutor, IToolRegistry } from './actors.protocols';
import { ConversationMachine, getMachine, initialWorkflowContext } from './machine';
import {
  initialWorkflowStateView,
  isAwaitingPermission,
  isRestingValue,
  toWorkflowStateView,
  WorkflowStateView,
} from './workflow-state.view';

/** Tout ce dont le workflow a besoin pour fonctionner. De chaque service, il ne connaît que le port. */
export type SendMessageToAIWorkflowDependencies = {
  // Ce que sa machine appelle pendant un tour.

  /** La conversation : y écrire un message, et savoir si elle appartient à la personne. */
  chatService: IChatActor;
  /** L'IA : lui envoyer le message de la personne, puis les résultats de ses outils. */
  aiService: IAIActor;
  /** Les outils que l'IA peut demander. */
  toolRegistry: IToolRegistry;
  /** Qui exécute un outil demandé. */
  toolExecutor: IToolExecutor;
  /** Qui dit si un outil s'exécute, attend l'accord de la personne, ou est refusé. */
  toolPolicy: IToolExecutionPolicy;
  /** Les instructions système données à l'IA à chaque échange. */
  systemContextProvider: SystemContextProvider;
  /** Réserve les ids des messages avant leur écriture (écriture rejouable). */
  idGenerator: IdGenerator;

  // Ce qu'il faut à son runtime.

  /** Où l'état de chaque instance est gardé. */
  workflowStates: WorkflowStateStore<WorkflowContext>;
  /** Le délai d'inactivité avant de quitter la mémoire, les journaux, l'inspection XState. */
  runtimeOptions?: WorkflowRuntimeOptions;

  // Ce qu'il fait savoir au reste de l'application.

  /** Où il publie ses événements, sans savoir comment ils sont transportés ni qui les consomme. */
  eventPublisher: EventPublisher;

  // Remplaçables dans les tests.

  /** L'horloge : les pannes, le temps passé sur une étape. */
  now?: () => Date;
  /** L'id d'un événement. Défaut : un UUID. */
  newEventId?: () => string;
};

type AssistantInstance = WorkflowInstance<ConversationMachine>;

/**
 * Le workflow « envoyer un message à l'IA ». Tout ce qui le fait fonctionner se lit dans cette classe :
 *
 * - ce dont il a besoin : ses dépendances (`SendMessageToAIWorkflowDependencies`), reçues à la
 *   construction et gardées dans `this.deps` ;
 * - comment il est hébergé : `buildRuntime` bâtit sa machine et la confie, avec sa définition, à un
 *   runtime, une instance par objectif. Le constructeur l'appelle : le runtime existe dès que le workflow
 *   est construit. Il garde l'état de chaque instance et la restaure au besoin (restaurer un snapshot
 *   relance l'étape qui était en cours) ;
 * - ses gestes : lire l'état, envoyer un message, répondre à une demande d'accord, oublier un objectif
 *   supprimé ;
 * - ses événements : il fait des faits que sa machine annonce ses événements, typés (`toEvent`), et les
 *   publie lui-même (`publish`).
 *
 * L'appartenance se vérifie ici, à chaque requête : chaque geste s'assure d'abord que la conversation de
 * l'objectif est celle de la personne, puis demande au runtime l'instance de l'objectif. Le runtime, lui,
 * ne sait pas à qui est une instance.
 */
export class SendMessageToAIWorkflow extends ApplicationWorkflow<
  ConversationMachine,
  SendMessageToAIWorkflowDependencies
> {
  /**
   * Le runtime de l'assistant : sa machine et sa définition, une instance par objectif.
   *
   * Appelée par le constructeur de la classe mère : elle ne lit que `this.deps`, et la machine qu'elle bâtit
   * reste ici, à portée des fonctions de la définition (voir `ApplicationWorkflow.buildRuntime`).
   */
  protected buildRuntime(): WorkflowRuntime<ConversationMachine> {
    const { deps } = this;

    // La machine ne reçoit que ses acteurs : elle ne connaît ni le runtime, ni le stockage, ni où publier.
    const machine = getMachine({
      chatService: deps.chatService,
      aiService: deps.aiService,
      toolRegistry: deps.toolRegistry,
      toolExecutor: deps.toolExecutor,
      toolPolicy: deps.toolPolicy,
      systemContextProvider: deps.systemContextProvider,
      idGenerator: deps.idGenerator,
      now: deps.now,
    });

    return new WorkflowRuntime(
      {
        name: AI_ASSISTANT_WORKFLOW,
        machine,
        // Au repos (prêt pour un message, ou en attente d'un accord), une instance peut quitter la mémoire.
        isResting: (snapshot) => isRestingValue(snapshot.value as WorkflowStateValue),
        // Un état stocké sans snapshot XState restaurable.
        recover: (state) => this.recover(machine, state),
        // Les faits que la machine annonce deviennent les événements de l'assistant.
        onAnnouncement: (announcement) => this.publish(announcement),
      },
      deps.workflowStates,
      deps.runtimeOptions,
    );
  }

  /**
   * L'état du workflow de cet objectif. Un workflow persisté est remis en mémoire (et son tour
   * interrompu reprend) ; un workflow qui n'a jamais servi est décrit sans être créé.
   */
  getState(objectiveId: string, ownerId: string): Promise<Result<WorkflowStateView>> {
    return runWithResult(
      async () => {
        await this.authorize(objectiveId, ownerId);
        const instance = await this.obtain(objectiveId, ownerId, false);
        return instance ? this.view(objectiveId, instance) : initialWorkflowStateView(objectiveId);
      },
      [ConversationNotFoundError],
      'Failed to read the workflow state',
    );
  }

  /** Démarrer le workflow de cet objectif, ou le reprendre s'il existe déjà. */
  startWorkFlow(objectiveId: string, ownerId: string): Promise<Result<WorkflowStateView>> {
    return runWithResult(
      async () => {
        await this.authorize(objectiveId, ownerId);
        return this.view(objectiveId, await this.require(objectiveId, ownerId));
      },
      [ConversationNotFoundError],
      'Failed to start the workflow',
    );
  }

  /** Envoyer un message : refusé (`WORKFLOW_BUSY`) tant qu'un tour est en cours. */
  sendMessage(objectiveId: string, ownerId: string, message: string): Promise<Result<WorkflowStateView>> {
    return runWithResult(
      async () => {
        await this.authorize(objectiveId, ownerId);
        const instance = await this.require(objectiveId, ownerId);

        if (instance.actor.getSnapshot().value !== WORKFLOW_READY_FOR_NEW_MESSAGE) {
          throw new WorkflowBusyError(objectiveId);
        }

        instance.actor.send({ type: 'message.send', userId: ownerId, objectiveId, prompt: message });
        return this.view(objectiveId, instance);
      },
      [ConversationNotFoundError, WorkflowBusyError],
      'Failed to send the message',
    );
  }

  /**
   * Répondre à une demande de permission d'exécution d'outil : transmet à la
   * machine (en attente dans WaitingForUserPermission) la décision de
   * l'utilisateur. `true` exécute l'outil, `false` l'annule.
   *
   * `toolCallId`, s'il est donné, doit être celui de l'outil en attente : une réponse à une
   * demande déjà passée est refusée.
   */
  respondToPermission(
    objectiveId: string,
    ownerId: string,
    permission: boolean,
    toolCallId?: string,
  ): Promise<Result<WorkflowStateView>> {
    return runWithResult(
      async () => {
        await this.authorize(objectiveId, ownerId);
        const instance = await this.obtain(objectiveId, ownerId, false);
        const snapshot = instance?.actor.getSnapshot();

        if (
          !instance ||
          !snapshot ||
          !isAwaitingPermission(snapshot.value as WorkflowStateValue) ||
          (toolCallId !== undefined && snapshot.context.currentToolCall?.id !== toolCallId)
        ) {
          throw new NoPendingPermissionError(objectiveId);
        }

        instance.actor.send({ type: 'user.response', permission });
        return this.view(objectiveId, instance);
      },
      [ConversationNotFoundError, NoPendingPermissionError],
      'Failed to answer the permission request',
    );
  }

  /**
   * Oublier le workflow d'un objectif supprimé : l'acteur s'arrête, même en plein tour, et l'état
   * persisté disparaît (il vit hors de la base, où la cascade ne l'atteint pas).
   *
   * À appeler une fois l'objectif supprimé : cette suppression a vérifié le propriétaire, et la
   * conversation n'est plus là pour le faire ici. Une panne du stockage est journalisée sans
   * remonter : l'objectif est déjà supprimé, et sans conversation cet état ne sera plus jamais lu.
   */
  forget(objectiveId: string): Promise<void> {
    return this.runtime.forget(objectiveId);
  }

  /** La conversation de l'objectif doit être celle de la personne : sinon, pour elle, il n'y en a pas. */
  private async authorize(objectiveId: string, ownerId: string): Promise<void> {
    if (!(await this.deps.chatService.hasConversation(objectiveId, ownerId))) {
      throw new ConversationNotFoundError(objectiveId);
    }
  }

  private async require(objectiveId: string, ownerId: string): Promise<AssistantInstance> {
    return (await this.obtain(objectiveId, ownerId, true)) as AssistantInstance;
  }

  /** L'instance en mémoire, sinon restaurée, sinon (si `create`) une nouvelle instance. */
  private async obtain(
    objectiveId: string,
    ownerId: string,
    create: boolean,
  ): Promise<AssistantInstance | null> {
    const instance = await this.runtime.obtain(objectiveId, { create });

    // La machine garde la personne de son dernier tour. Un état qui a servi à quelqu'un d'autre n'est pas
    // rendu : pour cette personne, il n'y a pas de conversation.
    const servedUserId = instance?.actor.getSnapshot().context.userId;
    if (servedUserId && servedUserId !== ownerId) throw new ConversationNotFoundError(objectiveId);

    return instance;
  }

  private view(objectiveId: string, instance: AssistantInstance): WorkflowStateView {
    const snapshot = instance.actor.getSnapshot();
    return toWorkflowStateView(
      objectiveId,
      {
        value: snapshot.value as WorkflowStateValue,
        context: snapshot.context,
      },
      this.now(),
    );
  }

  /**
   * Rebâtir l'instance d'un état stocké que le runtime ne sait pas restaurer : un document d'Apex (valeur
   * et contexte, sans snapshot XState), ou un snapshot qui ne se relit plus. Un état au repos se reprend
   * tel quel ; un tour qui était en cours ne peut pas être relancé : on revient au repos et on le dit.
   */
  private recover(
    machine: ConversationMachine,
    state: StoredWorkflowState<WorkflowContext>,
  ): SnapshotFrom<ConversationMachine> {
    const value = state.value as WorkflowStateValue;
    const resting = isRestingValue(value);
    const context: WorkflowContext = { ...initialWorkflowContext(), ...state.context };

    return machine.resolveState({
      value: resting ? value : WORKFLOW_READY_FOR_NEW_MESSAGE,
      context: resting
        ? context
        : {
            ...context,
            aiResponse: null,
            toolCallResults: [],
            currentToolCall: undefined,
            activity: [],
            lastError: {
              code: 'TURN_INTERRUPTED',
              message: 'The turn was interrupted and could not be resumed',
              step: typeof value === 'string' ? value : JSON.stringify(value),
              at: this.now().toISOString(),
            },
          },
    });
  }

  /**
   * Publier l'événement d'un fait que la machine vient d'annoncer (docs/adr/0010). Le runtime le remet tel
   * quel, une fois sauvegardé l'état qui l'a produit ; c'est ici qu'il devient un événement de
   * l'application. Une panne de la publication remonte au runtime, qui la journalise : elle n'atteint
   * jamais la machine.
   */
  private publish(announcement: WorkflowAnnouncement<ConversationMachine>): Promise<void> {
    return this.deps.eventPublisher.publish(this.toEvent(announcement));
  }

  /**
   * L'événement d'un fait : son nom, et dans sa charge ce qu'il faut pour le comprendre sans rien savoir du
   * workflow. La personne du tour est dans le contexte de la machine ; l'objectif est la clé de l'instance
   * (une instance par objectif). Un fait ajouté à la machine doit trouver ici son événement : sans lui, ce
   * fichier ne compile plus.
   */
  private toEvent({ key, fact, snapshot }: WorkflowAnnouncement<ConversationMachine>): AssistantEvent {
    const id = this.deps.newEventId?.() ?? crypto.randomUUID();
    const turn = { userId: snapshot.context.userId, objectiveId: key };

    switch (fact.type) {
      case 'turn.succeeded':
        return {
          id,
          type: AI_ASSISTANT_EVENTS.turnSucceeded,
          payload: { ...turn, replyMessageId: fact.replyMessageId },
        };
      case 'turn.failed':
        return {
          id,
          type: AI_ASSISTANT_EVENTS.turnFailed,
          payload: { ...turn, code: fact.code, step: fact.step, message: fact.message, at: fact.at },
        };
    }
  }

  private now(): Date {
    return this.deps.now?.() ?? new Date();
  }
}

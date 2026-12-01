import type { WorkflowDefinition } from '@org/workflow-runtime';
import {
  AI_ASSISTANT_WORKFLOW,
  AssistantEventPublisher,
  AssistantEventsDependencies,
} from '../events/assistant-events';
import { WORKFLOW_READY_FOR_NEW_MESSAGE, WorkflowContext, WorkflowStateValue } from '../model/workflow.model';
import { ConversationMachine, getMachine, initialWorkflowContext, MachineDependencies } from './machine';
import { isRestingValue } from './workflow-state.view';

/**
 * Le workflow de l'assistant, tel que le runtime l'héberge : la machine munie de ses ports, et ce que le
 * runtime ne sait pas seul (comment relire un document d'Apex, quand une instance est au repos, que faire
 * des faits que la machine annonce). À qui appartient une instance, le runtime n'a pas à le savoir : c'est
 * `SendMessageToAIWorkflow` qui le vérifie.
 *
 * `events` : où le workflow publie ses événements. La machine, elle, ne reçoit que `deps`.
 */
export function aiAssistantWorkflow(
  deps: MachineDependencies,
  events: AssistantEventsDependencies,
): WorkflowDefinition<ConversationMachine> {
  const machine = getMachine(deps);
  const publisher = new AssistantEventPublisher(events);

  return {
    name: AI_ASSISTANT_WORKFLOW,
    machine,
    // Les faits de la machine deviennent les événements de l'assistant : le workflow les publie lui-même.
    onAnnouncement: (announcement) => publisher.publish(announcement),
    isResting: (snapshot) => isRestingValue(snapshot.value as WorkflowStateValue),
    // Document d'Apex (valeur + contexte), ou snapshot inutilisable. Un état au repos se reprend tel quel ;
    // un tour qui était en cours ne peut pas être relancé : on revient au repos et on le dit.
    recover: (state) => {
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
                at: new Date().toISOString(),
              },
            },
      });
    },
  };
}

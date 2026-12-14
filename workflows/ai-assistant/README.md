# ai-assistant

Orchestrateur XState « envoyer un message à l'IA » : compose `chat`, `objective` et `ai` sans connaître leur infrastructure.

Le workflow est une classe, `SendMessageToAIWorkflow` (un `ApplicationWorkflow` de
`@org/workflow-runtime`), et tout ce qui le fait fonctionner s'y lit : ses dépendances, reçues à la
construction ; sa machine et son runtime, qu'il bâtit lui-même ; ses gestes, qui vérifient à qui
est une conversation ; ses événements, qu'il construit d'après les faits de sa machine et publie
lui-même par `EventPublisher` (`@org/event-bus`). Ils sont déclarés, avec leur nom et leur charge,
dans `events/assistant-events.ts` : `TurnSucceededEvent` (`ai-assistant.turn.succeeded`) et
`TurnFailedEvent` (`ai-assistant.turn.failed`), qui disent la personne du tour et l'objectif. La
machine (`workflow/machine.ts`) ne sort pas de la lib.

- Tests : `npx nx vite:test ai-assistant`
- Lint : `npx nx lint ai-assistant`
- Types : `npx nx typecheck ai-assistant`

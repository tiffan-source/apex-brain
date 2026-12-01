# ai-assistant

Orchestrateur XState « envoyer un message à l'IA » : compose `chat`, `objective` et `ai` sans connaître leur infrastructure.

Hébergé par `@org/workflow-runtime` (`aiAssistantWorkflow`). Le workflow vérifie lui-même à qui est
une conversation (`SendMessageToAIWorkflow`), et fait lui-même des faits de sa machine ses
événements dans le bus (`events/assistant-events.ts` : `ai-assistant.turn.succeeded`,
`ai-assistant.turn.failed`).

- Tests : `npx nx vite:test ai-assistant`
- Lint : `npx nx lint ai-assistant`
- Types : `npx nx typecheck ai-assistant`

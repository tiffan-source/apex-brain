# event-bus

Le contrat de publication des événements de l'application
([ADR 0010](../../docs/adr/0010-runtime-des-workflows-et-bus-d-evenements.md)), et rien d'autre (tag
`type:runtime`) :

- `BusEvent<TType, TPayload>` : l'enveloppe d'un fait, trois champs (`id`, `type`, `payload`). Ce qu'il
  faut pour le comprendre (la personne, l'objectif, une date) est dans sa charge, sous un nom du
  métier. Chaque workflow déclare ses événements avec leur nom et leur charge
  (`workflows/ai-assistant/src/lib/events/assistant-events.ts`).
- `EventPublisher` : `publish(event)`. Qui publie ne sait ni qui consomme, ni comment l'événement est
  transporté, et n'attend pas ce que ses consommateurs en font.

La lib ne transporte rien et ne connaît aucun consommateur : ni abonnement, ni livraison, ni cycle de
vie. Le transport est choisi par l'application, qui branche `EventPublisher` sur l'émetteur
d'événements de NestJS (`apps/api/src/events/`) ; les consommateurs y sont des handlers déclarés avec
`@OnEvent`.

- Lint : `npx nx lint event-bus`
- Types : `npx nx typecheck event-bus`

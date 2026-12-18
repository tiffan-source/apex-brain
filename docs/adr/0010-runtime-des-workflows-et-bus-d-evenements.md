# ADR 0010 — Le runtime des workflows et le bus d'événements

- Statut : accepté
- Date : 2026-11-23 (révisée le 2026-11-24 : le bus Redis, la livraison par instance, l'arrêt ; le
  2026-12-01 : le runtime ne connaît ni propriétaire ni bus, le workflow publie lui-même ses
  événements, l'état n'est plus publié ; un workflow bâtit lui-même son runtime ; et le 2026-12-14 :
  `event-bus` réduit au contrat de publication, les consommateurs en handlers NestJS, l'enveloppe
  à trois champs, le système d'abonnement, le bus Redis et la livraison par instance retirés ; le
  2026-12-19 : le runtime héberge aussi des workflows qui finissent)

## Contexte

La lib du workflow de l'assistant (`workflows/ai-assistant`) portait de plus en plus de choses qui ne
sont pas son travail. Sa façade hébergeait les acteurs (un par objectif, restauration, éviction,
arrêt) et persistait chaque transition par un port de stockage ; la machine appelait un rappel
`onTurnSucceeded` pour le quota d'Akari ; la façade journalisait les pannes de tour. Chaque nouvelle
réaction à un tour (statistiques, notification, coût par modèle…) aurait ajouté un paramètre à la
machine. Et les clients interrogent l'état chaque seconde pour suivre un tour.

## Décision

1. **Un runtime générique héberge les workflows.** `workflows/runtime` (`@org/workflow-runtime`, tag
   `type:runtime`) garde une instance XState par clé : verrou par clé, création ou restauration
   (restaurer un snapshot relance l'étape en cours), sauvegarde ordonnée de chaque transition par le
   port `WorkflowStateStore`, éviction des instances au repos, arrêt, oubli. Il reçoit une
   définition (`WorkflowDefinition` : nom, machine munie de ses ports, `recover`, `isResting`,
   `onAnnouncement`) et ne sait rien d'autre. En particulier, il ne sait pas à qui appartient une
   instance : il la rend à qui la demande, et c'est à celui qui la demande d'avoir vérifié qu'il en
   a le droit. Un workflow apporte sa machine, ses ports et les règles d'une requête (pour
   l'assistant : à qui la conversation, vérifié à chaque requête ; un tour en cours ; un accord en
   attente).

   **Un workflow est une classe, et il bâtit lui-même son runtime.** Il étend
   `ApplicationWorkflow` (même lib) : il reçoit à la construction tout ce dont il a besoin (les
   ports de sa machine, où garder l'état, où publier), et la classe mère lui impose `buildRuntime`,
   où il instancie son `WorkflowRuntime` avec sa machine et sa définition. Elle l'appelle dans son
   constructeur : le runtime existe dès que le workflow est construit. Elle porte aussi ce que tout
   workflow doit à qui l'héberge (`evictIdle`, `shutdown`). L'application ne câble ni machine, ni
   définition, ni runtime : elle construit le workflow avec ses dépendances. Tout ce qui fait un
   workflow se lit ainsi dans sa classe.

   **Une machine peut finir.** Celle de l'assistant ne finit jamais : elle revient au repos entre
   deux tours. Celle d'un geste mené jusqu'à son terme (inviter un collaborateur,
   [ADR 0012](./0012-collaboration-sur-un-objectif.md)) atteint un état final. L'instance a alors
   fini : le runtime remet ses derniers faits au workflow, efface son état stocké et la retire de
   la mémoire ; sa clé est de nouveau libre. Sans cela, le dernier état stocké, celui d'avant la
   fin, relançait sa dernière étape à la prochaine demande de sa clé. Un geste qui doit rendre
   l'issue de son instance l'attend par `whenDone(clé)`, que le runtime résout avec le dernier
   état : le workflow n'écoute pas l'acteur, le runtime reste seul à le faire. L'attente échoue
   si l'instance s'arrête avant d'avoir fini (arrêt du serveur, oubli, erreur inattendue).
2. **La machine annonce des faits ; le workflow en fait ses événements et les publie.** La machine
   déclare ses faits avec l'action `emit` d'XState, sans dépendance. Le runtime est le seul à
   écouter les acteurs, parce que lui seul sait quand il en crée, en restaure ou en libère un. Mais
   il ne fait que remettre ces faits au workflow, tels quels (`onAnnouncement({ key, fact,
   snapshot })` dans la définition) : un par un, dans l'ordre, après avoir sauvegardé l'état qui
   les a produits. Il ne les enveloppe pas, ne les nomme pas et ne publie rien. C'est le workflow
   qui en fait des événements de l'application et qui les publie, par un contrat : `EventPublisher`
   (`libs/event-bus`), `publish(event)` et rien d'autre. Il ne sait ni qui les consomme, ni
   comment ils sont transportés, et la publication n'attend pas ce que ses consommateurs en font.
   Personne d'autre n'écoute les acteurs, et ni une erreur du workflow ni celle d'un consommateur
   ne remontent dans la machine.
3. **Un événement tient en trois champs, et chaque workflow type les siens.** L'enveloppe,
   `BusEvent<TType, TPayload>`, porte un `id`, un `type` (`<workflow>.<fait>`) et une `payload`.
   Elle a perdu ce qui ne valait pas pour tout événement : `source` (le nom de l'événement dit
   déjà d'où il vient), `key` et `ownerId` (propres aux workflows : la personne et l'objectif
   sont dans la charge, sous leur nom, `userId` et `objectiveId`), `occurredAt` (aucun besoin ;
   une date qui fait partie du fait est dans sa charge, comme celle d'une panne) et `audience`
   (voir 5). Un workflow déclare ses événements avec leur nom et leur charge : pour l'assistant,
   `TurnSucceededEvent` et `TurnFailedEvent` (`events/assistant-events.ts`), que
   `SendMessageToAIWorkflow` construit d'après les faits de sa machine. Un transport porte un
   `BusEvent` sans connaître ces charges.
4. **Les consommateurs sont des handlers NestJS.** `EventPublisher` est branché sur l'émetteur
   d'événements de NestJS (`@nestjs/event-emitter`, dans `apps/api/src/events/`), et l'API
   déclare ce qu'elle fait d'un événement avec `@OnEvent`, comme un contrôleur déclare ses routes
   (`AssistantEventHandlers`) : compter l'usage d'Akari et prévenir le client
   (`ai-assistant.turn.succeeded`), journaliser une panne (`ai-assistant.turn.failed`). NestJS
   branche ces handlers au démarrage et les retire à l'arrêt. Il n'y a plus de système
   d'abonnement à nous : ni `subscribe`, ni file par abonné, ni mode de livraison, ni
   enregistrement à la main dans `onModuleInit`. Un handler reçoit l'événement et confie le
   travail à un service ; son erreur est journalisée par NestJS, sans atteindre le workflow ni
   les autres handlers. Les libs des workflows et des domaines ne connaissent pas NestJS : seule
   l'application porte ses décorateurs.
5. **Ce qui sort vers un client se décide dans l'application, pas dans l'événement.** Qui publie
   annonce un fait ; il ne dit pas s'il peut être montré. Le flux SSE (`AssistantEventStream`) ne
   consomme aucun événement : les clients s'y abonnent, objectif par objectif, et il leur porte
   les notifications que l'application lui adresse (un `Subject` RxJS, filtré par personne et par
   objectif). C'est un handler qui décide d'en adresser une, à qui, et avec quoi : aujourd'hui,
   pour `ai-assistant.turn.succeeded`, le seul id de la réponse. Un événement sans un tel
   handler n'atteint aucun client : une panne porte un message technique, elle reste au serveur.
   Le flux ne porte pas l'état : il se lit, et se suit pendant un tour, par `GET …/assistant`,
   comme avant. Publier l'état à chaque transition (un `state.changed` que le runtime
   construisait d'après la définition) a été retiré : ce n'est pas le rôle du runtime. Si on y
   revient, ce sera au workflow de l'annoncer et de le publier.
6. **Un seul processus, pour l'instant.** L'émetteur d'événements de NestJS ne sort pas du
   processus : seule l'instance qui publie un événement le reçoit. C'est accepté, l'API tourne
   sur une instance. Le bus Redis (`libs/redis`, `EVENT_BUS=redis`) et le choix de livraison d'un
   abonné (`one-instance`, `every-instance`) ne servaient qu'à relier plusieurs instances : ils
   sont retirés avec le système d'abonnement, et rien ne les remplace. Le transport reste un
   choix de l'application, fait en un seul endroit (`EventsModule`) : le jour où il faudra relier
   plusieurs instances, il changera sans toucher au contrat ni aux workflows (un autre adaptateur
   d'`EventPublisher`, et des handlers déclarés avec `@EventPattern` de `@nestjs/microservices`,
   sur Redis par exemple).
7. **L'arrêt suit les dépendances.** Les flux SSE se terminent avant que le serveur HTTP ne ferme
   ses connexions (il attendrait sinon que chaque client s'en aille) ; le runtime termine ses
   sauvegardes et la remise des faits, donc leur publication par le workflow ; NestJS retire les
   handlers en dernier (le module de son émetteur est global : ses crochets d'arrêt passent après
   ceux des modules de l'application), ils reçoivent donc encore ces derniers événements.

Un événement est un fait (`turn.succeeded`), jamais un état de la machine : la règle de
l'[ADR 0005](./0005-activite-de-l-assistant.md) pour `activity` vaut pour ses consommateurs.

## Conséquences

- Le workflow ne dépend plus de ceux qui réagissent à ses tours : il publie par `EventPublisher`.
  Il confie le stockage de l'état au runtime qu'il bâtit, sans y écrire lui-même. Le runtime ne
  dépend ni de la publication, ni d'aucun workflow.
- **`libs/event-bus` n'est plus qu'un contrat** : un type et une classe abstraite, sans
  transport, sans abonnés, sans cycle de vie. Ce que nous avions écrit pour distribuer les
  événements (abonnements, files, attente des abonnés, fermeture, simulation de plusieurs
  instances) est supprimé, pas déplacé : NestJS le fait.
- **Un workflow se lit dans une seule classe.** `SendMessageToAIWorkflow` reçoit beaucoup de
  dépendances (les acteurs de sa machine, le stockage, où publier) et tient plusieurs choses :
  bâtir son runtime, les règles d'une requête, ses événements. C'est voulu : tout cela est le
  workflow, il ne connaît ses services que par leurs ports, et rien n'en est dispersé dans l'API.
  À revoir si des règles qui ne sont pas les siennes y entrent (rôles, quotas : elles restent
  dehors), ou quand un deuxième workflow répétera les mêmes morceaux (ils remonteront dans la
  classe mère).
- **Le runtime d'un workflow est bâti dans le constructeur de la classe mère** : il est
  disponible dès que le workflow existe, et une machine mal définie arrête le démarrage du
  serveur, pas la première requête. En contrepartie, `buildRuntime` s'exécute avant le
  constructeur de la classe fille, dont les champs n'existent pas encore : elle ne lit que
  `this.deps` (la classe mère garde les dépendances avant de l'appeler) et garde ce qu'elle bâtit
  en chemin, la machine, dans ses variables locales. Une classe de workflow n'a donc ni
  constructeur ni champs à elle. Un runtime bâti sans machine ou sans stockage (lus dans un champ
  qui n'existe pas encore) est refusé à la construction, plutôt qu'à la première requête.
- **L'appartenance se vérifie à chaque requête, dans le workflow.** La façade de l'assistant
  interroge la conversation à chaque appel, même quand l'instance est déjà en mémoire : une lecture
  de plus par lecture d'état, y compris pendant l'interrogation d'un tour. Elle refuse aussi un
  état qui a servi à quelqu'un d'autre, d'après le contexte de sa machine.
- **Les clients interrogent toujours l'état.** Le flux SSE annonce la réponse d'Akari ; il ne
  remplace pas l'interrogation chaque seconde.
- **Au plus une fois, et rien n'est gardé.** Un événement part après la sauvegarde de l'état qui
  l'a produit, mais il se perd si le serveur tombe entre les deux. L'émetteur de NestJS ne garde
  ni ne rejoue rien : un handler qui échoue ne reprend pas son travail, et à l'arrêt, un handler
  encore au travail n'est pas attendu. Le comptage d'usage est asynchrone, une fraction de
  seconde après la fin du tour : [#9](https://github.com/tiffan-source/apex-brain/issues/9)
  accepte déjà un léger dépassement. Un effet qui ne devra jamais se perdre demandera une boîte
  d'envoi : le runtime, qui tient à la fois la sauvegarde et la remise des faits, pourra écrire
  les faits avec le snapshot et les remettre de nouveau après un redémarrage, sans toucher aux
  machines.
- Les handlers d'un événement sont appelés dans l'ordre où les événements sont publiés, mais un
  handler asynchrone n'attend pas que le précédent ait fini son travail. Aucun consommateur
  actuel n'en dépend : le journal d'usage est écrit sous l'id de la réponse, la notification du
  client et le journal des pannes sont immédiats.
- **Plusieurs instances de l'API : hors de cette décision.** Un événement ne quitte pas
  l'instance qui le publie. Le comptage et le journal des pannes se font là où le tour a lieu,
  une seule fois ; mais un flux SSE ouvert sur une autre instance n'apprendrait rien de ce tour.
  Et la contrainte de l'[ADR 0004](./0004-orchestrateur.md) demeure, une même
  conversation ne doit vivre que sur une instance à la fois : lire son état (`GET …/assistant`,
  l'ouverture du flux SSE) sur une instance qui ne l'héberge pas la restaure là aussi, et un
  snapshot restauré relance l'étape en cours, deux instances joueraient le même tour. Tout cela
  est à régler avant d'en lancer plusieurs : le transport des événements, qui reçoit quoi (une
  réaction du serveur une seule fois, un flux SSE sur chaque instance), et le routage ou le
  verrou d'une conversation.
- Le runtime héberge un deuxième workflow, l'invitation d'un collaborateur
  ([ADR 0012](./0012-collaboration-sur-un-objectif.md)). Il ne répète rien de l'assistant au-delà
  de `buildRuntime` (ni événements, ni appartenance d'une instance) : rien n'est remonté dans la
  classe mère. Une instance n'y vit que le temps d'une requête, et son état reste en mémoire : un
  workflow dont l'instance devrait survivre à un redémarrage aura besoin d'un stockage durable à
  lui, celui de Firestore étant aujourd'hui taillé pour l'assistant.

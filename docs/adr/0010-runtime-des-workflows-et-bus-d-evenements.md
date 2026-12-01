# ADR 0010 — Le runtime des workflows et le bus d'événements

- Statut : accepté
- Date : 2026-11-23 (révisée le 2026-11-24 : le bus Redis, la livraison par instance, l'arrêt ; et
  le 2026-12-01 : le runtime ne connaît ni propriétaire ni bus, le workflow publie lui-même ses
  événements, l'état n'est plus publié ; un workflow bâtit lui-même son runtime)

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
2. **La machine annonce des faits ; le workflow en fait ses événements et les publie.** La machine
   déclare ses faits avec l'action `emit` d'XState, sans dépendance. Le runtime est le seul à
   écouter les acteurs, parce que lui seul sait quand il en crée, en restaure ou en libère un. Mais
   il ne fait que remettre ces faits au workflow, tels quels (`onAnnouncement({ key, fact,
   snapshot })` dans la définition) : un par un, dans l'ordre, après avoir sauvegardé l'état qui
   les a produits. Il ne les enveloppe pas, ne les nomme pas et ne connaît pas le bus. C'est le
   workflow qui en fait des événements de l'application (pour l'assistant,
   `SendMessageToAIWorkflow` : `id`, `type` préfixé par le nom du workflow, `source`, `key`,
   `ownerId` lu dans le contexte de sa machine, `audience`, `occurredAt`, `payload`) et qui les
   publie dans le bus, un port (`EventBus`, `libs/event-bus`), dont il ne reçoit que de quoi
   publier (`EventPublisher`). Personne d'autre ne s'abonne aux acteurs, et ni une erreur du
   workflow ni celle d'un abonné ne remontent dans la machine.
3. **Les réactions sont des abonnés du bus**, branchés par l'API : le comptage d'usage d'Akari
   (`ai-assistant.turn.succeeded`), la journalisation des pannes (`ai-assistant.turn.failed`).
4. **Les clients reçoivent les événements publics de leur objectif par un flux SSE.** Le flux ne
   porte pas l'état : il se lit, et se suit pendant un tour, par `GET …/assistant`, comme avant.
   Publier l'état à chaque transition (un `state.changed` que le runtime construisait d'après la
   définition) a été retiré : ce n'est pas le rôle du runtime. Si on y revient, ce sera au workflow
   de l'annoncer et de le publier.
5. **Deux implémentations du bus**, choisies par la configuration (`EVENT_BUS`) : en mémoire quand
   l'API n'a qu'une instance, Redis (pub/sub, `libs/redis`) dès qu'elle en a plusieurs. Un abonné
   dit où il reçoit les événements (`delivery`) :
   - `one-instance` (par défaut) : sur l'instance qui publie, sans passer par Redis. Ce sont les
     réactions du serveur : un tour n'est compté qu'une fois, une panne journalisée qu'une fois, et
     ni l'un ni l'autre ne dépend de Redis.
   - `every-instance` : sur chaque instance, par Redis, celle qui publie comprise (un seul chemin,
     donc ni doublon ni désordre). C'est le flux SSE : le client est connecté à une instance, le
     tour tourne peut-être sur une autre.

   Avec le bus en mémoire, les deux reviennent au même.
6. **L'arrêt suit les dépendances.** Les flux SSE se terminent avant que le serveur HTTP ne ferme
   ses connexions (il attendrait sinon que chaque client s'en aille) ; le runtime termine ses
   sauvegardes et la remise des faits, donc leur publication par le workflow ; le bus se ferme en
   dernier, quand ses abonnés ont traité ce qu'ils ont reçu. Un abonné ne se désabonne pas avant :
   il perdrait les derniers événements.

Un événement est un fait (`turn.succeeded`), jamais un état de la machine : la règle de
l'[ADR 0005](./0005-activite-de-l-assistant.md) pour `activity` vaut pour les abonnés. Son
`audience` dit s'il peut sortir du serveur : `public` vers le client de la personne, `internal`
jamais (une panne porte un message technique).

## Conséquences

- Le workflow ne dépend plus de ceux qui réagissent à ses tours : il publie dans le bus
  (`EventPublisher`). Il confie le stockage de l'état au runtime qu'il bâtit, sans y écrire
  lui-même. Le runtime ne dépend ni du bus, ni d'aucun workflow.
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
- **Au plus une fois.** Un événement part après la sauvegarde de l'état qui l'a produit, mais il
  peut se perdre si le serveur tombe entre les deux, ou (Redis) si une instance est déconnectée au
  moment où il passe : Redis ne garde rien, et une publication perdue avec sa connexion n'est
  jamais renvoyée (Redis a pu la recevoir, elle serait livrée deux fois). Le comptage d'usage devient asynchrone, une fraction de seconde après la fin
  du tour : [#9](https://github.com/tiffan-source/apex-brain/issues/9) accepte déjà un léger
  dépassement. Un effet qui ne devra jamais se perdre demandera une boîte d'envoi : le runtime, qui
  tient à la fois la sauvegarde et la remise des faits, pourra écrire les faits avec le snapshot et
  les remettre de nouveau après un redémarrage, sans toucher aux machines.
- L'ordre est garanti par instance et par abonné, pas d'une instance à l'autre.
- Redis injoignable au démarrage : le serveur ne démarre pas (une adresse fausse se voit tout de
  suite). Une coupure ensuite : chaque connexion se rétablit seule, la panne et le rétablissement
  sont journalisés une fois ; entre les deux, les flux des clients ne reçoivent plus rien, les
  réactions du serveur continuent. L'état, lui, se lit toujours (`GET …/assistant`).
- Plusieurs instances de l'API : Redis transporte les événements de l'une à l'autre, mais la
  contrainte de l'[ADR 0004](./0004-orchestrateur.md) demeure, une même conversation ne doit
  vivre que sur une instance à la fois. Or lire l'état d'une conversation (`GET …/assistant`,
  l'ouverture du flux SSE) sur une instance qui ne l'héberge pas la restaure là aussi, et un
  snapshot restauré relance l'étape en cours : deux instances joueraient le même tour. Point
  ouvert, à régler avant d'en lancer plusieurs (routage par objectif, verrou partagé, ou lecture
  de l'état stocké sans restauration ailleurs que sur l'instance qui l'héberge).
- Le runtime hébergera les prochains workflows.

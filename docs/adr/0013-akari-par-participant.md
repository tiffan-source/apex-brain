# ADR 0013 — Akari par participant

- Statut : proposé
- Date : 2026-12-16

## Contexte

Un objectif principal a aujourd'hui une conversation et un Akari, ceux de son propriétaire. Le
workflow vérifie à chaque requête que la conversation de l'objectif est celle de la personne, et
range l'état d'Akari sous l'id de l'objectif ([ADR 0004](./0004-orchestrateur.md),
[ADR 0010](./0010-runtime-des-workflows-et-bus-d-evenements.md)).

Avec la collaboration ([ADR 0012](./0012-collaboration-sur-un-objectif.md)), plusieurs personnes
travaillent au même objectif, et le droit d'un collaborateur se vérifie à l'entrée de l'API. Trois
faits du code d'Akari comptent :

- il écrit après la fin de la requête, sans jeton, par le service interne du domaine objectif ;
- ses deux outils d'écriture (`createTask`, `createSubObjective`) demandent toujours l'accord, et
  l'accord passe par une route ;
- ses trois outils reçoivent de l'IA l'id de l'objectif à lire ou à modifier, et agissent avec
  l'id de la personne. Akari peut donc lire ou écrire dans n'importe quel objectif de la personne,
  pas seulement celui de la conversation. C'est sans conséquence tant que tout lui appartient.

## Options

À qui est la conversation :

- **Au propriétaire seul** : les collaborateurs n'ont pas Akari.
- **Une conversation commune** aux participants : chacun lit ce que les autres demandent, et un
  participant répondrait à la demande d'accord d'un autre.
- **Une par participant**, que lui seul lit.

Où vérifier le droit quand Akari écrit pour un collaborateur :

- **Dans le workflow**, au moment d'exécuter l'outil : la vérification tient quel que soit
  l'outil, mais la collaboration entre dans le workflow.
- **À l'entrée de l'API**, quand la personne lance ou approuve un tour : le workflow ne sait rien
  de la collaboration. Cela ne tient que si toute écriture passe par un accord.

## Décision

- **Une conversation par participant**, que lui seul lit. Il n'y a pas de conversation commune.
  `conversations` reçoit la personne ; les conversations existantes deviennent celles du
  propriétaire de leur objectif. Comme aujourd'hui, c'est la base qui crée et efface la
  conversation : à la création de l'objectif pour le propriétaire, à l'acceptation pour un
  collaborateur, à la fin de la collaboration. Un collaborateur réinvité repart d'une
  conversation vide.
- **Un Akari par participant** : son état est rangé sous l'objectif et la personne, et non plus
  sous l'objectif seul. Un ancien état est repris à la première lecture de son propriétaire, sans
  rien perdre (la mémoire de l'échange, un accord en attente). L'application oublie l'état quand
  une collaboration prend fin, et celui de chaque participant quand l'objectif est effacé.
- **Tout participant parle à Akari**, lecteur compris. Les tours de chacun comptent sur son propre
  quota ([ADR 0009](./0009-droits-akari.md)) et y restent après la fin de la collaboration.
- **Akari agit au nom du propriétaire de l'arbre**, jamais avec plus de droit que la personne. À
  l'envoi d'un message, l'application donne au workflow l'id du propriétaire et le droit de la
  personne : les outils d'écriture ne sont pas proposés à un lecteur.
- **L'accord se vérifie à l'entrée** : dire oui exige le droit d'écriture à cet instant
  (`403 WRITE_RIGHT_REQUIRED`). Un collaborateur repassé en lecture ne peut plus que refuser.
  D'où une règle : **un outil d'Akari qui écrit demande toujours l'accord**.
- **Akari ne sort pas de l'arbre de sa conversation** : ses outils refusent un objectif ou une
  étape hors de cet arbre, pour tout le monde. Sans cela, un collaborateur lui ferait lire ou
  modifier un autre objectif du propriétaire. C'est une règle d'Akari : elle vit dans les outils
  du workflow.
- **Akari annonce ce qu'il écrit** : quand un outil d'écriture a réussi, la machine annonce le
  fait et le workflow publie un événement, comme pour `turn.succeeded`
  ([ADR 0010](./0010-runtime-des-workflows-et-bus-d-evenements.md)). L'application en fait un
  signal pour les autres participants ([ADR 0014](./0014-temps-reel-un-flux-par-personne.md)).
  Écarté : signaler à chaque tour réussi, qui ferait relire les autres pour rien et leur dirait
  quand quelqu'un parle à Akari.

## Conséquences

- **Le domaine chat ne change pas** : son port reçoit toujours le propriétaire de la
  conversation, qui est désormais le participant et non plus le propriétaire de l'objectif. Seul
  l'adaptateur filtre autrement.
- **La RLS** des conversations et des messages passe du propriétaire de l'objectif à la personne
  de la conversation. Sans cela, le propriétaire lirait en base les conversations de ses
  collaborateurs.
- **Le workflow change** : son état porte le propriétaire de l'arbre et le droit de la personne,
  ses outils vérifient l'arbre, sa machine annonce un fait de plus.
- **Un tour en cours s'arrête** quand la collaboration prend fin, comme aujourd'hui quand
  l'objectif est effacé.
- **Un accord en attente** d'un collaborateur repassé en lecture reste en attente jusqu'à ce
  qu'il le refuse.
- **Le journal d'usage d'Akari** garde son champ `ownerId` : il désigne la personne dont le tour
  compte, propriétaire ou collaboratrice.
- **Un nouvel outil d'écriture sans accord** casserait la vérification à l'entrée : il faudrait
  alors revérifier le droit dans le workflow.

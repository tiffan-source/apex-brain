# ADR 0014 — Temps réel : un flux par personne, qui porte des signaux

- Statut : proposé
- Date : 2026-12-16

## Contexte

Avec la collaboration ([ADR 0012](./0012-collaboration-sur-un-objectif.md)), ce qu'un participant
change doit apparaître chez les autres sans qu'ils rechargent. Il en va de même d'une invitation
reçue, d'un droit modifié, d'un retrait.

Le serveur a déjà un flux SSE, celui d'Akari, ouvert par personne et par objectif : il ne porte
que `turn.succeeded`, après quoi le client relit
([ADR 0010](./0010-runtime-des-workflows-et-bus-d-evenements.md)). Aucun client ne le lit encore :
web et mobile interrogent l'état d'Akari chaque seconde. Les clients savent en revanche relire
l'arbre après ce qu'Akari y écrit.

Un domaine ne peut pas importer le bus d'événements, et l'annonce d'un fait ne doit pas être faite
par le cas d'usage : les domaines métier restent intacts.

## Options

Ce que porte le flux :

- **La donnée** : l'élément changé, que le client pose dans son arbre. Rien à relire, mais un
  message perdu ou arrivé dans le désordre laisse le client faux, et le contrat grossit avec
  chaque geste.
- **Un signal** : ce qu'il faut relire. Une lecture de plus par signal, mais un message perdu est
  rattrapé par la relecture suivante.

Qui annonce un changement :

- **Le cas d'usage**, par un port du domaine : écarté, l'annonce n'est pas son affaire.
- **Chaque méthode de contrôleur**, après son appel : une ligne par route, qu'on peut oublier sur
  une route nouvelle.
- **Un intercepteur NestJS** autour des routes : ni le cas d'usage ni le contrôleur ne changent.
- **Les changements de la base**, écoutés par le serveur : tout écrivain est vu, mais c'est un
  second transport à configurer.

## Décision

- **Un signal, pas la donnée** : le serveur dit quoi relire, le client relit. C'est déjà la règle
  du flux d'Akari.
- **Quatre signaux**, et rien sur la présence (qui est en ligne, qui écrit) :
  - `tree.changed { objectiveId }` : l'arbre d'un objectif partagé a changé, par le geste d'un
    participant ou par ce qu'Akari y ajoute ;
  - `participants.changed { objectiveId }` : les participants ont changé, ou, pour le
    propriétaire, les invitations en attente ;
  - `invitations.changed` : les invitations faites à la personne ont changé ;
  - `access.changed { objectiveId }` : le droit de la personne a changé, elle a été retirée, ou
    l'objectif a été effacé.
- **Un flux par personne** : `GET /v2/events` (SSE), ouvert une fois par client, porte tous les
  signaux adressés à la personne. Une invitation concerne un objectif que l'invité ne peut pas
  encore ouvrir : un flux par objectif ne pourrait pas la porter. Le flux d'Akari ne change pas.
- **L'auteur d'un geste ne reçoit pas son propre signal** : il part vers les autres participants.
- **Un intercepteur annonce** : avant la commande, il lit l'objectif principal et ses
  participants ; après, si elle a réussi, il adresse le signal. Lire avant couvre l'effacement :
  après, il n'y a plus d'objectif où retrouver les participants. Les gestes de la collaboration
  passent par le même intercepteur.
- **Ce qu'Akari écrit** arrive par l'événement que publie le workflow
  ([ADR 0013](./0013-akari-par-participant.md)) : un handler de l'application en fait
  `tree.changed` pour les autres participants. La personne qui parle à Akari relit après son tour,
  comme aujourd'hui.

Qui reçoit quoi, l'auteur du geste toujours exclu :

| Ce qui arrive | Signal | À qui |
|---|---|---|
| un geste sur l'arbre, ou un ajout d'Akari | `tree.changed` | les autres participants |
| inviter, annuler | `invitations.changed` | l'invité, s'il a un compte |
| accepter, quitter | `participants.changed` | les autres participants |
| refuser | `participants.changed` | le propriétaire |
| changer le droit, retirer | `access.changed` | le collaborateur visé |
| changer le droit, retirer | `participants.changed` | les autres participants |
| effacer l'objectif | `access.changed` | les collaborateurs |

## Conséquences

- **Ce flux sera le premier que les clients lisent.** Ils relisent à chaque signal, comme ils le
  font déjà après ce qu'Akari écrit. La lecture du flux se fait dans les dépôts des clients.
- **Une lecture par signal** : un arbre très actif fait relire souvent ses participants.
- **Un second appareil de l'auteur n'est pas prévenu**, comme aujourd'hui. Le prévenir demandera
  que le client marque ses commandes pour reconnaître ses propres signaux, faute de quoi il
  relirait après chacun de ses gestes.
- **Une seule instance** : comme le bus, un signal ne quitte pas le processus qui l'émet
  ([ADR 0010](./0010-runtime-des-workflows-et-bus-d-evenements.md)).
- **Au plus une fois** : un signal perdu n'est pas rejoué. Un client qui ouvre le flux, ou s'y
  reconnecte, doit relire pour se rattraper.
- **Une route de commande sans l'intercepteur** n'annonce rien : les autres participants ne
  voient son effet qu'à leur prochaine relecture.

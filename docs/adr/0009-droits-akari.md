# ADR 0009 — Droits Akari : des règles par rôle et un journal d'usage, dans Firestore

- Statut : accepté
- Date : 2026-12-15

## Contexte

Akari était ouvert sans limite à toute personne connectée, et chaque message coûte un appel au
modèle. On veut un usage illimité pour certains comptes (`premium`, `admin`) et un essai limité pour
les autres (`standard`) ([#9](https://github.com/tiffan-source/apex-brain/issues/9)).

Ces limites suivent la stratégie commerciale du moment. Elles doivent pouvoir changer à tout
instant, sans nouvelle version : passer de 3 à 10 messages, compter par jour ou par mois, suspendre
les limites, retirer Akari à un rôle. Bientôt, certains comptes choisiront aussi le modèle d'Akari,
et les règles devront l'accueillir.

Deux contraintes viennent du reste du système :

- les rôles sont vérifiés à l'entrée de l'API, et ni le métier ni le workflow ne les connaissent
  ([ADR 0008](./0008-roles.md)) ; le workflow publie ses tours réussis sans savoir qui les écoute
  ([ADR 0010](./0010-runtime-des-workflows-et-bus-d-evenements.md)) ;
- les messages sont supprimés en cascade avec leur objectif : les compter dans leur table
  permettrait de remettre son quota à zéro en supprimant un objectif.

Firestore est déjà là pour l'état des workflows ([ADR 0004](./0004-orchestrateur.md)), et sa
console permet de modifier un document à la main.

## Options écartées

- **Compter dans la table des messages** : la cascade rend les messages avec l'objectif supprimé.
- **Écrire les règles au démarrage** (script, valeurs par défaut posées par le serveur) : un
  redémarrage écraserait un réglage fait dans la console.
- **Un champ d'activation sur la règle** : une règle absente vaut déjà refus, un seul geste suffit.
- **Garder les règles en cache** : un réglage ne vaudrait qu'à l'expiration du cache. Elles sont
  relues à chaque envoi.
- **Réserver le quota à l'envoi** : on vérifie à l'envoi et on compte à la fin du tour ; un léger
  dépassement est accepté quand une personne lance des tours en même temps sur plusieurs objectifs.

## Décision

### Les règles

Collection **`akari-rules`**, un document par rôle, dont l'id est le nom du rôle (`standard`,
`premium`, `admin`) :

| Champ | Type dans la console | Sens |
|---|---|---|
| `messageLimit` | `number` (entier, 0 ou plus) ou `null` | messages par fenêtre ; `null` = illimité |
| `window` | `string` : `total`, `day` ou `month` | la fenêtre de comptage |

- Un rôle sans document n'a pas de règle : il n'a pas accès à Akari. Une personne dont aucun rôle
  n'a de règle reçoit `403 FORBIDDEN`, et le serveur l'écrit dans ses logs (`No Akari rule for
  user…`) pour qu'un oubli de configuration se voie.
- Les règles sont relues à chaque envoi, sans cache : un réglage vaut dès l'envoi suivant.
- Avec plusieurs rôles, la règle la plus généreuse l'emporte : illimité bat tout, sans consulter le
  journal ; sinon celle qui laisse le plus de messages.
- Un document peut porter d'autres champs : cette version les ignore. Les « modèles autorisés »
  s'ajouteront ainsi, sans revoir la structure.
- Une règle saisie de travers (limite absente, en texte, négative ou à virgule ; fenêtre absente ou
  inconnue) est une **erreur**, jamais une règle devinée : l'envoi répond `500` aux personnes qui
  ont ce rôle, et le log nomme le document (`Malformed Akari rule in akari-rules/<rôle>`). Une limite
  manquante ne passe donc jamais pour « illimité ». On corrige dans la console ; rien n'est à
  redémarrer.
- Aucun script n'écrit les règles, ni au démarrage ni ailleurs : elles se créent à la main (voir
  la procédure).

### Le journal d'usage

Collection **`akari-usages`**, un document par tour réussi :

- son id est celui du message réservé pour la réponse d'Akari ;
- son contenu : `{ ownerId: string, objectiveId: string, at: timestamp }`.

Il est écrit avec `create`, qui échoue quand le document existe : un tour rejoué après un
redémarrage est annoncé avec le même id et ne compte pas deux fois, il garde sa première date. Le
journal ne dépend d'aucun objectif ni d'aucune conversation, et rien ne le purge : supprimer un
objectif ne rend pas ses messages. `objectiveId` n'entre dans aucun comptage, il renseigne qui lit
le journal.

La consommation d'une personne est une agrégation `count()` : Firestore compte, aucun document
n'est téléchargé.

| Fenêtre | Requête | Index |
|---|---|---|
| `total` | `ownerId == <personne>` | l'index automatique du champ |
| `day`, `month` | `ownerId == <personne>` et `at >= <début de fenêtre>` | **composite**, à créer |

L'index composite — collection `akari-usages`, `ownerId` croissant puis `at` croissant, portée
« collection » — est déclaré dans
[`libs/firebase/firestore.indexes.json`](../../libs/firebase/firestore.indexes.json), que
`firebase.json` désigne à la CLI. Sans lui, Firestore refuse la requête d'une fenêtre `day` ou
`month` (`FAILED_PRECONDITION`) : tout envoi d'une personne limitée répondrait `500`. Les tests du
journal tournent sur une Firestore simulée qui n'a que les index de ce fichier, et qui refuse comme
la vraie : changer la requête sans la déclaration, ou l'inverse, casse un test.

### Les fenêtres

Calendaires, en UTC, quel que soit le fuseau du serveur ou de la personne. Le début est compris, la
remise à zéro exclue.

| `window` | Compte les tours… | `resetsAt` dans le refus |
|---|---|---|
| `total` | depuis toujours | `null` |
| `day` | depuis minuit UTC | le prochain minuit UTC |
| `month` | depuis le 1ᵉʳ du mois à minuit UTC | le 1ᵉʳ du mois suivant à minuit UTC |

Changer la fenêtre d'une règle n'efface rien : les tours déjà enregistrés sont recomptés dans la
nouvelle fenêtre dès l'envoi suivant.

### Ce qui compte

Un tour qui se termine par une réponse d'Akari, au moment où elle est écrite : le workflow publie
`ai-assistant.turn.succeeded`, et un handler de l'API l'enregistre (`AkariAccess.record`). Un tour
qui a demandé un accord compte une fois, accord donné ou refusé. Ne comptent pas : un tour en panne,
un tour abandonné, un envoi refusé.

### Où vit quoi

- `libs/akari-access` (identité) : les ports `AkariRuleSource` et `AkariUsageJournal`, et la
  décision `AkariAccess.check` (autorisé, aucune règle, quota épuisé) ; un mécanisme du système, sans
  cas d'usage.
- `libs/firebase` : `FirebaseAkariRuleSource` et `FirebaseAkariUsageJournal`.
- `apps/api` : `AkariQuotaGuard` sur la seule route d'envoi, après la garde des rôles ; le handler
  qui enregistre le tour ; le branchement des ports. `AKARI_ACCESS_STORE` choisit `firestore` (par
  défaut) ou `memory`, comme `WORKFLOW_STATE_STORE` pour l'état des workflows. En mémoire, les
  règles sont celles de départ et le journal est perdu au redémarrage : pour le développement et
  les tests, jamais pour la production.

### Les pannes

- **À la vérification** (lecture des règles ou comptage) : l'erreur remonte, l'envoi répond `500`,
  comme pour une panne de Supabase. Akari ne s'ouvre jamais sans limite, et l'IA n'est pas appelée.
- **À l'enregistrement** d'un tour : l'erreur est journalisée et n'atteint pas le tour, dont la
  réponse reste écrite ([ADR 0010](./0010-runtime-des-workflows-et-bus-d-evenements.md)). Ce tour
  n'est pas compté.

## Procédure : avant de déployer

À faire dans la console Firebase du projet (`FIREBASE_PROJECT_ID`), sur la base que le serveur
utilise (`(default)`, ou `FIREBASE_DATABASE_ID`), **avant** de déployer une version qui lit les
règles dans Firestore. Sans les règles, plus personne n'a accès à Akari après le déploiement
([#14](https://github.com/tiffan-source/apex-brain/issues/14)).

1. **Les règles de départ.** Firestore › Données › créer la collection `akari-rules`, puis trois
   documents. Saisir l'id du document (ne pas laisser la console en générer un) et choisir le type
   de chaque champ :

   | Id du document | `messageLimit` | `window` |
   |---|---|---|
   | `standard` | type `number` : `3` | type `string` : `total` |
   | `premium` | type `null` | type `string` : `total` |
   | `admin` | type `null` | type `string` : `total` |

   `null` est un type de la console, pas le texte « null » ; `3` est un nombre, pas un texte.

2. **L'index composite.** Firestore › Index › Composite › Créer un index : collection
   `akari-usages`, champ `ownerId` croissant, champ `at` croissant, portée « Collection ». Attendre
   qu'il soit actif. La même chose depuis le dépôt, avec la CLI Firebase :

   ```bash
   firebase deploy --only firestore:indexes --project <FIREBASE_PROJECT_ID>
   ```

   Si la CLI propose de supprimer des index du projet absents du fichier, refuser. Les règles de
   départ, toutes en fenêtre `total`, ne se servent pas de cet index ; on le crée quand même
   maintenant, pour que passer une règle à `day` ou `month` ne casse rien le jour venu.

   La collection `akari-usages` n'a pas à être créée : le premier tour réussi l'écrit.

3. **Les règles de sécurité Firestore.** Le serveur passe par le SDK Admin, qu'elles ne concernent
   pas. Vérifier qu'elles refusent `akari-rules` et `akari-usages` à tout client : une personne qui
   pourrait écrire sa règle ou effacer ses usages n'aurait plus de quota.

4. **Déployer, puis vérifier** : un compte `standard` est refusé à son 4ᵉ message avec
   `AKARI_QUOTA_EXCEEDED`, un compte `premium` ne l'est pas.

## Régler une règle, à chaud

Dans la console, sur le document du rôle ; le changement vaut dès l'envoi suivant.

- Changer la limite : `messageLimit` (par exemple `10`).
- Suspendre la limite d'un rôle : `messageLimit` de type `null`.
- Changer la fenêtre : `window` (`total`, `day`, `month`). L'index composite doit être actif avant
  `day` ou `month`.
- Retirer Akari à un rôle : supprimer son document.

## Créer la règle d'un nouveau rôle

1. Le rôle doit d'abord exister dans le code et être déployé : il s'ajoute à `ROLES`
   (`libs/user`), sinon il est ignoré à la lecture du jeton ([ADR 0008](./0008-roles.md)) ; à
   `@Roles` sur la route d'envoi (`AssistantController`), sinon la garde des rôles le refuse avant
   toute règle ; et aux règles de départ en mémoire (`STARTING_AKARI_RULES`), que le compilateur
   réclame.
2. Créer le document `akari-rules/<rôle>` avec `messageLimit` et `window`, comme à l'étape 1 de la
   procédure. Tant qu'il manque, une personne qui n'a que ce rôle reçoit `403 FORBIDDEN`, et le log
   le signale.

## Conséquences

- L'accès à la route d'envoi reste écrit dans le code : l'ouvrir ou la fermer à un rôle demande une
  version. Seuls la limite et la fenêtre se règlent à chaud.
- Le comptage part de zéro pour tout le monde au déploiement : l'historique des messages n'est pas
  repris.
- Aucune route ne rend le quota restant, et aucune interface n'édite les règles : la console
  Firestore en tient lieu.
- Le journal grandit sans limite. Un `count()` est facturé à la lecture d'index, par tranche de
  1 000 entrées parcourues : sur une fenêtre `total`, son coût suit l'historique de la personne.
- L'index ne se vérifie pas en test : l'émulateur Firestore n'exige aucun index, et la Firestore
  simulée ne connaît que la déclaration du dépôt, pas l'état du projet. Les deux adaptateurs ont été
  vérifiés une fois contre le vrai SDK sur l'émulateur (15 décembre 2026) : `create` refusé sur un id
  déjà écrit, comptage par personne et par fenêtre, date stockée en `timestamp`.
- En local et en e2e, aucun Firestore n'est nécessaire (`AKARI_ACCESS_STORE=memory`, et des
  doublures en mémoire dans l'application de test).

# Apex Brain

Le serveur d'Apex : une API REST NestJS qui délivre toutes les capacités métier d'Apex
(objectifs, étapes, pas, focus du jour, collaboration sur un objectif, conversation, assistant
Akari) au client web et au client mobile. Un seul dépôt, un seul cerveau : la logique métier, la
résolution des dépendances (Supabase, Gemini, Firebase, Resend) et l'orchestrateur XState vivent ici.

- [Plan et état d'avancement](docs/plan.md)
- [Architecture](docs/architecture.md) et [décisions](docs/adr/)
- [Contrat de l'API](docs/api.md) (et `/docs` sur le serveur)

## Démarrer

Prérequis : Node 22.12+ ou 24 (`nvm use`), Docker et la [CLI Supabase](https://supabase.com/docs/guides/local-development)
pour la base locale.

```bash
npm ci
supabase start                       # base locale, migrations de supabase/migrations
supabase status -o env               # API_URL, ANON_KEY, SERVICE_ROLE_KEY
cp apps/api/.env.example apps/api/.env   # puis remplir (voir les commentaires)
npx nx serve api                     # http://localhost:3000, documentation sur /docs
```

En local, `WORKFLOW_STATE_STORE=memory` et `AKARI_ACCESS_STORE=memory` évitent d'avoir besoin de
Firestore : l'état des conversations en cours, la trace des invitations terminées et le journal
d'usage d'Akari sont alors perdus au redémarrage, et les règles d'Akari sont celles de départ
(3 messages pour `standard`, illimité pour `premium` et `admin`). `INVITATION_MAILER=memory` évite d'avoir besoin de Resend et du modèle d'e-mail
dans Firestore : aucun e-mail d'invitation ne part.

## Commandes

Tout passe par Nx (`npx nx …`), comme dans Apex.

| Tâche | Commande |
|---|---|
| Serveur de développement (reconstruit et relance à chaque modification) | `npx nx serve api` |
| Build de production (`dist/apps/api/main.js`) | `npx nx build api` |
| Tests d'un projet | `npx nx vite:test <projet>` |
| Tous les tests, le lint, les types | `npx nx run-many -t vite:test lint typecheck` |
| Seulement ce qui a changé | `npx nx affected -t vite:test lint typecheck` |
| Intégration contre le Supabase local | `npx nx run api:test-integration` (variables de `supabase status -o env`) |

Projets : `api`, `chore`, `objective`, `collaboration`, `user`, `auth`, `akari-access`,
`tree-access`, `chat`, `ai`, `supabase`, `gemini`, `firebase`, `resend`, `ai-assistant`,
`collaboration-invitation`, `workflow-runtime`, `event-bus`.

## Structure

```text
apps/api/                 Application NestJS : racine de composition et adaptateurs HTTP
libs/chore/               Noyau partagé (Result, CoreError, IdGenerator)
libs/objective|chat/      Domaines : cas d'usage, ports, modèles, queries, erreurs
libs/collaboration/       Domaine : invitations, collaborations, objectifs partagés (six gestes)
libs/user|auth/           Identité : la personne, ses rôles, la connexion
libs/akari-access|tree-access/  Accès : le quota d'Akari, la place d'une personne sur un arbre
libs/ai/                  Capacité générique de génération IA
libs/supabase|gemini|firebase|resend/  Adaptateurs d'infrastructure
workflows/ai-assistant/   Orchestrateur XState de l'assistant
workflows/collaboration-invitation/  Orchestrateur XState de l'invitation d'un collaborateur
supabase/                 Schéma de la base (migrations)
docs/                     Plan, architecture, décisions, contrat de l'API
```

## Déployer

`npx nx build api` produit un seul fichier, `dist/apps/api/main.js` : le code de l'app et des libs
y est regroupé, les paquets npm restent externes. Sur l'hôte : `npm ci --omit=dev` à la racine,
puis `node dist/apps/api/main.js`, avec la configuration de `apps/api/.env.example` en variables
d'environnement. `GET /health` sert de sonde de vie.

Avant de déployer, les règles d'Akari et l'index de son journal d'usage doivent exister dans
Firestore : ils se créent à la main, selon la procédure de
l'[ADR 0009](docs/adr/0009-droits-akari.md). Sans les règles, personne n'a accès à Akari.

La collaboration ([ADR 0012](docs/adr/0012-collaboration-sur-un-objectif.md)) demande, avant la mise
en production : la **confirmation d'e-mail activée** sur le projet Supabase hébergé (sans elle,
n'importe qui accepterait l'invitation d'une adresse qu'il ne possède pas), un **domaine d'envoi
vérifié** chez Resend, les variables `RESEND_API_KEY`, `INVITATION_EMAIL_FROM` et
`FIREBASE_PROJECT_ID`, sans lesquelles le serveur ne démarre pas, et le **modèle de l'e-mail
d'invitation** dans Firestore : le document `email-templates/collaboration-invitation`, avec trois
textes `subject`, `text` et `html` (le lien vers le client web s'y écrit), où peuvent figurer
`{{inviter}}`, `{{inviterName}}`, `{{inviterEmail}}` et `{{objectiveTitle}}`. Sans lui, inviter une
adresse sans compte échoue. L'état de chaque demande d'invitation est gardé dans la collection
Firestore `collaboration-invitation-states`, qui se crée toute seule : vérifier que les **règles de
sécurité Firestore la refusent à tout client**, car elle porte des adresses e-mail.

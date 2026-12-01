# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Overview

Apex Brain is the server of Apex (objectives → stages/sub-objectives → steps/tasks, an Eisenhower
"today focus", a per-objective conversation and the Akari AI assistant). It is an **Nx 23
monorepo** (TypeScript 6, ESM) with a **NestJS 12** app (`apps/api`) that exposes the domain
libraries over a REST API to the Apex web client (repo `tiffan-source/apex`, Angular) and the
mobile client (React Native). The libraries were ported from Apex (`libs/*`, `worklfows/ai-assistant`)
and keep their architecture. Code is in English; **docs, code comments, commit messages are in
French** — match that.

Read `docs/plan.md` (what was ported, fixed, what's left), `docs/architecture.md` (layers,
dependency rules, how to add a use case) and `docs/api.md` (HTTP contract) before larger changes.
Decisions live in `docs/adr/`.

## Commands

`package.json` has no scripts; everything runs through Nx (`npx nx …`).

| Task | Command |
|------|---------|
| Dev server (rebuild + restart on change) | `npx nx serve api` |
| Production build → `dist/apps/api/main.js` | `npx nx build api` |
| Unit/e2e tests (one project) | `npx nx vite:test <project>` |
| Everything | `npx nx run-many -t vite:test lint typecheck build` |
| Single test file | `npx nx vite:test api -- test/objectives.e2e.spec.ts` |
| Integration vs local Supabase | `npx nx run api:test-integration` and `SUPABASE_INTEGRATION=1 npx nx vite:test supabase` (env from `supabase status -o env`) |
| Integration vs a real Redis | `REDIS_INTEGRATION=1 REDIS_URL=redis://127.0.0.1:6379 npx nx vite:test redis` |

- Projects: `api`, `chore`, `objective`, `user`, `auth`, `akari-access`, `chat`, `ai`, `supabase`, `gemini`, `firebase`, `redis`, `ai-assistant` and `workflow-runtime` (both in `workflows/`, spelled correctly here), `event-bus`.
- Test target is `vite:test` (Vitest 4). Build and tests both go through **Vite 8 / Oxc**, which emits decorator metadata (`emitDecoratorMetadata`), so `@nestjs/swagger` can read route params and bodies.
- Node 22.12+ or 24. `npm install` with npm 11 may skip install scripts: they're whitelisted in `package.json` `allowScripts`.
- Config: `apps/api/.env` (copy `.env.example`), validated at boot by `apps/api/src/config/environment.ts` (zod). `WORKFLOW_STATE_STORE=memory` avoids Firestore locally; `EVENT_BUS=memory` (default) is right for one instance, `EVENT_BUS=redis` + `REDIS_URL` for several.

## Architecture

Clean/hexagonal, enforced by `@nx/enforce-module-boundaries` tags in `eslint.config.mjs`:
`type:kernel` (chore) ← `type:domain` (objective, chat, ai — never import each other nor
any SDK/NestJS) ← `type:workflow` (ai-assistant) ← `type:infra` (supabase, gemini, firebase, redis) ←
`type:app` (api). `type:identity` (user, auth, akari-access — the person, their roles, sign-in,
their Akari quota; `auth` and `akari-access` depend on `user`) sits beside the domains: only
infra and the app may import it, never a domain or the workflow, which only get the owner id.
`type:runtime` (workflow-runtime, event-bus) hosts XState workflows generically and carries their
events; only workflows, infra and the app may import it.

- **Commands vs BFF reads** (`docs/adr/0006-commandes-et-bff.md`): a use case is a **command named after the person's gesture** (`RenameObjective`, `ClarifyObjective`, `MoveTask`, `CompleteTask`…), never a generic edit; the name goes use case → `operationId` → route (`PATCH /v2/objectives/{id}/rename`; `PATCH` = pure change, `POST` = creation/mixed, `DELETE`). Commands return the whole created/modified entity without children (`ObjectiveCommandOutput`, `TaskCommandOutput`); a no-op command succeeds. **BFF reads** are client-shaped ports in the domain's `bff/` folder (`@org/objective/bff`), implemented directly by Supabase, exposed under `/v2/bff` (tag `bff`); commands, domain code outside `bff/` and Akari must not import them (lint; only infra/app use `allowBffImports`). Objective `done` in v2 is the raw `objectives.done` column, which nothing maintains (assumed).
- **Versions**: every route is under `/v2` (except `/health`); `/v1` was removed entirely (`docs/adr/0007-retrait-de-la-v1.md`), so `/v1/…` answers 404. URI versioning is kept for a future v3.
- **Use cases** (`libs/*/src/lib/usecases/*.usecase.ts`) return `Promise<Result<T>>` via `runWithResult(action, [ExpectedError…], fallback)`; unlisted errors become `UNKNOWN_ERROR`. Use cases are **business only** (a gesture of the people using Apex): a system mechanism that controls or counts what they do (rights, quotas, usage journal) never gets use cases, `Result` or `CoreError`s — it exposes a plain service returning decisions as values, plus neutral ports (`libs/akari-access`: `AkariAccess.check`/`record`, `AkariRuleSource`, `AkariUsageJournal`). **Queries** (`*.query.ts`) are ports with no business logic; infra failures propagate (→ 500), "not found" is `null` (→ 404).
- **Ownership is explicit**: the server talks to Supabase with the secret key (RLS bypassed but still enabled in DB), so every port takes `ownerId` and every Supabase adapter filters on `user_id`; another person's row is "not found" (404). `SupabaseObjectiveRepository.save` refuses to upsert rows owned by someone else. See `docs/adr/0002-acces-aux-donnees.md`. Never add a data access path without the owner filter and an integration test of the isolation.
- **Auth** (`docs/adr/0003-authentification.md`): stateless `AuthProvider` port; Supabase Auth behind the API. A global `AuthGuard` verifies `Authorization: Bearer` via `GetCurrentUserUseCase` (`auth.getClaims`); `@Public()` opens a route; `@CurrentUser()` / `@AccessToken()` read the request. Sign-in/refresh use ephemeral Supabase clients (`createAuthClient()`) so a person's session never leaks into the shared secret-key client.
- **Roles** (`docs/adr/0008-roles.md`): `User` (in `libs/user`) carries `roles` (`admin` | `premium`; none = basic account), read by the Supabase adapter from `app_metadata.roles` (never `user_metadata`) and returned by `/v2/auth/me`. `@Roles([...])` on a route or controller (any one role suffices, the method overrides the class) is enforced by the global `RolesGuard`, right after `AuthGuard`: `403 FORBIDDEN`. Domains, use cases and the workflow never see roles. No route is restricted yet.
- **Workflow runtime** (`workflows/runtime`, `docs/adr/0010-runtime-des-workflows-et-bus-d-evenements.md`): `WorkflowRuntime` hosts the actors of one workflow from a `WorkflowDefinition` (name, machine with its ports, `recover`, `isResting`, `onAnnouncement`): one actor per key, per-key lock, create or restore, every transition persisted in order with `getPersistedSnapshot()` through the `WorkflowStateStore` port (Firestore adapter in `libs/firebase`), idle eviction, `shutdown`, `forget`. It knows nothing about a specific workflow, **nor who owns an instance** (`obtain(key, { create })` hands it to whoever asks: the caller checks ownership first, in the workflow), **nor the event bus** (it must not import `@org/event-bus`). It is the only listener of the actors, but it only relays: the facts a machine announces with XState `emit` are handed as is to the workflow (`onAnnouncement({ key, fact, snapshot })`), one at a time, in order, **after** saving the state that produced them; a handler error is logged and never reaches the machine. Turning facts into application events and publishing them is the workflow's job, never the runtime's; so is publishing a state. Never subscribe to actors elsewhere; react to the bus.
- **Event bus** (`libs/event-bus`, in memory; `libs/redis`, Redis pub/sub for several API instances, `EVENT_BUS=redis`): workflows publish their application events on it (`BusEvent`: `id`, `type` = `<workflow>.<fact>`, `source`, `key`, `ownerId`, `audience`, `occurredAt`, `payload`). At most once: an event can be lost if the server dies between the save and the publication. A subscriber chooses `delivery`: `one-instance` (default: only on the instance that publishes, without Redis — server reactions such as Akari counting, so a turn counts once) or `every-instance` (on every instance through Redis — what follows a connection, i.e. the SSE stream, since the turn may run elsewhere). Redis down at boot → the server doesn't start; later outages: reconnects alone, `every-instance` subscribers miss events meanwhile, a publish is never resent. Shutdown order: SSE streams complete in `beforeApplicationShutdown`, the runtime finishes its saves and hands the last facts to the workflow (which publishes them), the bus closes last (global adapters module) after its subscribers drained — never unsubscribe reactions earlier. Open point before running several instances: reading a conversation's state on an instance that doesn't host it restores it there and re-runs the step (ADR 0010).
- **Assistant** (`workflows/ai-assistant`, `docs/adr/0004-orchestrateur.md`): XState v5 machine, one actor per objective (restoring re-runs an interrupted step; message ids are reserved before writing so replays don't duplicate). Every invoke has `onError` → back to `Ready For New Message` with `lastError`. The machine announces `turn.succeeded` (`replyMessageId`) and `turn.failed` (code, step, technical message); the workflow itself turns them into bus events and publishes them (`AssistantEventPublisher`, `events/assistant-events.ts`: `ai-assistant.turn.succeeded` is public, `ai-assistant.turn.failed` internal, `ownerId` read from the machine context). The state is not published anywhere (no `state.changed`): clients read and poll `GET …/assistant`. The API reacts in `assistant.subscribers.ts` (Akari usage journal, failure logs) and streams an objective's public events to its owner over SSE (`GET /v2/objectives/{id}/assistant/events`, `assistant-event-stream.ts`: events only, never the state; 401/404 as JSON before streaming); the machine has no callback. `aiAssistantWorkflow(deps, { bus })` is its definition for the runtime; the facade `SendMessageToAIWorkflow` keeps the request rules on top of the runtime: returns `Result<WorkflowStateView>`, checks conversation ownership on every request (`hasConversation`, even when the instance is already in memory, since the runtime knows no owner; it also refuses a state whose machine context names someone else), rejects concurrent sends (`WORKFLOW_BUSY`), and `forget`s the workflow of a deleted objective (its state lives outside the SQL cascade). System instructions come from `SystemContextProvider`; tools and instructions are re-sent with tool results (Gemini Interactions only keeps history).
- **Stages and steps have no order**: they are independent. The API returns an objective's/stage's `done` as the DB column (see above); only Akari derives it from the steps (`ObjectiveInternalService`: at least one task, all done, sub-objectives included). Clients only read it. Sorting by creation only keeps the display stable, it means nothing.
- **Composition** (`apps/api`): `adapters/production-adapters.module.ts` binds every port in `adapters/ports.ts` to Supabase/Gemini/Firestore; feature modules (`auth`, `objectives`, `conversation`, `assistant`) build use cases from ports with `useFactory`/`inject`. The assistant module builds `ASSISTANT_RUNTIME` (a `WorkflowRuntime` of `aiAssistantWorkflow(…)`) and `SendMessageToAIWorkflow` on top of it. E2E tests swap the adapters module for in-memory doubles (`apps/api/test/support/test-app.ts`); `t.settle()` waits for the runtime's saves, the workflow's publications and the bus subscribers (counting follows the end of a turn asynchronously). `createTestApp({}, { infrastructure: createTestInfrastructure(), bus: cluster.instance() })` with `InMemoryEventBusCluster` (`@org/event-bus/testing`) runs several API instances in one test, linked like Redis.
- **HTTP layer**: v2 controllers in `apps/api/src/objectives/v2/` and `objectives/bff/`, each route with `@ApiOperation({ operationId })` = the command name. zod schemas per context (`*.schemas.ts`) validate via `@Body({ schema })` / `@Param(name, { schema })` + `StandardSchemaValidationPipe`, generate OpenAPI (`/docs`, `/docs-json`) and check responses in e2e tests. Errors are `{ error: { code, message, details? } }`; code → status in `http/api-error.ts`. Controllers return the use case output as is (`unwrap(result)`).
- **Test doubles**: each lib exposes in-memory fakes at `@org/<lib>/testing` (`src/testing.ts`), importable from tests only (lint rule). They mimic adapter semantics (owner filter, duplicate ids rejected like Postgres, creation order).

## Conventions

- NestJS classes: **always `@Inject(Token)` on constructor params**, and `import type` for types used in decorated signatures (lint rule `consistent-type-imports` in `apps/api`).
- File suffixes as in Apex: `*.usecase.ts`, `*.repository.ts`, `*.query.ts`, `*.command.ts`, `*.mapper.ts`, `*.error.ts`, `protocols/*.ts`; plus `*.module.ts`, `*.controller.ts`, `*.schemas.ts` in the app. Path aliases `@org/<lib>`.
- New SQL goes in `supabase/migrations/` with explicit GRANTs to `service_role` (new tables are no longer auto-exposed by Supabase).
- Clients follow an assistant turn through `activity` (public step codes and the journal of the turn, `docs/adr/0005-activite-de-l-assistant.md`), polling `GET …/assistant` (the SSE stream only carries events such as `turn.succeeded`, never the state): a new visible step is a new code in `WORKFLOW_ACTIVITY_STEPS`, never a tool name or a machine state. `value` is deprecated.
- `docs/plan.md` tracks what's done and next; update it with significant changes.

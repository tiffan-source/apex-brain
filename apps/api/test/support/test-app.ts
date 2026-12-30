import type { DynamicModule, INestApplication, Type } from '@nestjs/common';
import { Module } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { InteractiveAIProvider } from '@org/ai';
import { ScriptedAIProvider } from '@org/ai/testing';
import { AkariRuleSource, AkariUsageJournal, Clock } from '@org/akari-access';
import {
  ControllableClock,
  InMemoryAkariRuleSource,
  InMemoryAkariUsageJournal,
} from '@org/akari-access/testing';
import { SendMessageToAIWorkflow } from '@org/ai-assistant';
import { AuthProvider } from '@org/auth';
import { InMemoryAuthProvider } from '@org/auth/testing';
import { Authorization, InMemoryAuthorization } from '@org/authorization';
import { AddMessageCommand, GetConversationsQuery } from '@org/chat';
import { createInMemoryChatInfrastructure } from '@org/chat/testing';
import { IdGenerator } from '@org/chore';
import { CollaborationRepository } from '@org/collaboration';
import { SequentialIdGenerator } from '@org/chore/testing';
import { AddInvitationCommand, GetInvitationQuery, RemoveInvitationCommand } from '@org/invitation';
import {
  InMemoryAddInvitationCommand,
  InMemoryGetInvitationQuery,
  InMemoryRemoveInvitationCommand,
} from '@org/invitation/testing';
import { IsMainObjectiveQuery, ObjectiveRepository, TaskRepository } from '@org/objective';
import { GetObjectiveTreeQuery } from '@org/objective/bff';
import { OpenFgaCollaborationRepository } from '@org/openfga';
import { createInMemoryObjectiveInfrastructure } from '@org/objective/testing';
import type { Role } from '@org/user';
import { GetUserByEmailQuery } from '@org/user';
import { InMemoryGetUserByEmailQuery } from '@org/user/testing';
import { InMemoryWorkflowStateStore, WorkflowStateStore } from '@org/workflow-runtime';
import request from 'supertest';
import { PORTS } from '../../src/adapters/ports';
import { AppModule } from '../../src/app.module';
import type { Environment } from '../../src/config/environment';
import { loadEnvironment } from '../../src/config/environment';
import { configureApp } from '../../src/configure-app';

export const TEST_ENVIRONMENT = {
  NODE_ENV: 'test',
  SUPABASE_URL: 'http://supabase.test',
  SUPABASE_PUBLISHABLE_KEY: 'publishable',
  SUPABASE_SECRET_KEY: 'secret',
  GEMINI_API_KEY: 'gemini',
  WORKFLOW_STATE_STORE: 'memory',
  AKARI_ACCESS_STORE: 'memory',
  CORS_ORIGINS: 'http://localhost:4200',
  // Assez haut pour que les tests ne butent pas sur la limitation de débit (testée à part).
  THROTTLE_DEFAULT_LIMIT: '10000',
  THROTTLE_AUTH_LIMIT: '10000',
  THROTTLE_ASSISTANT_MESSAGE_LIMIT: '10000',
};

@Module({})
class InMemoryAdaptersModule {}

/**
 * L'application complète (modules, gardes, validation, filtre d'erreurs, configuration HTTP, événements),
 * branchée sur des doublures en mémoire à la place de Supabase, Gemini, Firestore et OpenFGA. `modules`
 * ajoute des modules propres à un test (des routes qui n'existent que pour lui) ; `authorization`
 * remplace l'autorisation en mémoire (par un vrai OpenFGA).
 */
export async function createTestApp(
  environmentOverrides: Record<string, string> = {},
  options: { modules?: Type[]; authorization?: Authorization } = {},
) {
  const objectives = createInMemoryObjectiveInfrastructure();
  const invitations = new InMemoryAddInvitationCommand();
  const chat = createInMemoryChatInfrastructure();
  const auth = new InMemoryAuthProvider();
  const authorization = new InMemoryAuthorization();
  const ai = new ScriptedAIProvider();
  const workflowStates = new InMemoryWorkflowStateStore();
  const akariRules = new InMemoryAkariRuleSource();
  const akariJournal = new InMemoryAkariUsageJournal();
  const clock = new ControllableClock();

  // Comme le trigger de la base : chaque objectif principal reçoit sa conversation.
  objectives.db.onObjectiveCreated((row) => {
    if (!row.parentId) chat.db.createConversation(row.id, row.ownerId);
  });
  // Comme la cascade de la base : la conversation disparaît avec son objectif.
  objectives.db.onObjectiveDeleted((row) => chat.db.deleteConversation(row.id));

  const adapters: DynamicModule = {
    module: InMemoryAdaptersModule,
    global: true,
    providers: [
      { provide: IdGenerator, useValue: new SequentialIdGenerator('id') },
      { provide: ObjectiveRepository, useValue: objectives.objectiveRepository },
      { provide: TaskRepository, useValue: objectives.taskRepository },
      { provide: IsMainObjectiveQuery, useValue: objectives.isMainObjectiveQuery },
      { provide: GetObjectiveTreeQuery, useValue: objectives.getObjectiveTreeQuery },
      {
        provide: GetUserByEmailQuery,
        useValue: new InMemoryGetUserByEmailQuery(() => auth.accounts.values()),
      },
      { provide: AddInvitationCommand, useValue: invitations },
      { provide: GetInvitationQuery, useValue: new InMemoryGetInvitationQuery(invitations.invitations) },
      {
        provide: RemoveInvitationCommand,
        useValue: new InMemoryRemoveInvitationCommand(invitations.invitations),
      },
      { provide: AuthProvider, useValue: auth },
      { provide: Authorization, useValue: options.authorization ?? authorization },
      // Les collaborations sont des relations de l'autorisation : le vrai dépôt, sur celle du test.
      {
        provide: CollaborationRepository,
        useValue: new OpenFgaCollaborationRepository(options.authorization ?? authorization),
      },
      { provide: GetConversationsQuery, useValue: chat.getConversationsQuery },
      { provide: AddMessageCommand, useValue: chat.addMessageCommand },
      { provide: InteractiveAIProvider, useValue: ai },
      { provide: WorkflowStateStore, useValue: workflowStates },
      { provide: AkariRuleSource, useValue: akariRules },
      { provide: AkariUsageJournal, useValue: akariJournal },
      { provide: Clock, useValue: clock },
    ],
    exports: [...PORTS],
  };

  const environment: Environment = loadEnvironment({ ...TEST_ENVIRONMENT, ...environmentOverrides });
  const moduleRef = await Test.createTestingModule({
    imports: [AppModule.register({ environment, adapters }), ...(options.modules ?? [])],
  }).compile();

  const app: INestApplication = moduleRef.createNestApplication({ logger: false });
  configureApp(app, environment);
  await app.init();

  const http = () => request(app.getHttpServer());

  /**
   * Attendre que l'assistant ait sauvegardé ses transitions et publié leurs événements. Ce que les
   * handlers en font ensuite (compter un tour, journaliser une panne) n'est pas attendu ici : un test
   * attend l'effet qu'il vérifie (`vi.waitFor`).
   */
  const settle = () => app.get(SendMessageToAIWorkflow).idle();

  /**
   * Créer une personne et rendre de quoi appeler l'API en son nom. Sans `roles`, elle a `standard`
   * comme tout nouveau compte ; `[]` donne un compte sans rôle.
   */
  const signIn = (email: string, roles?: readonly Role[]) => {
    const { id, accessToken } = auth.seedAccount(email, 'secret123', { roles });
    // Le trigger de la base ne crée jamais de compte sans rôle : on les lui retire ensuite.
    if (roles?.length === 0) auth.setRoles(email, []);
    return { id, accessToken, authorization: `Bearer ${accessToken}` };
  };

  return {
    app,
    http,
    signIn,
    objectives,
    invitations,
    chat,
    auth,
    authorization,
    ai,
    workflowStates,
    akariRules,
    akariJournal,
    clock,
    settle,
    close: () => app.close(),
  };
}

export type TestApp = Awaited<ReturnType<typeof createTestApp>>;

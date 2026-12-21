import type { DynamicModule, INestApplication, Type } from '@nestjs/common';
import { Module } from '@nestjs/common';
import { EventEmitter2 } from '@nestjs/event-emitter';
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
import { AddMessageCommand, GetConversationsQuery } from '@org/chat';
import { createInMemoryChatInfrastructure } from '@org/chat/testing';
import { IdGenerator } from '@org/chore';
import { SequentialIdGenerator } from '@org/chore/testing';
import { CollaborationRepository } from '@org/collaboration';
import type { InvitationContext } from '@org/collaboration-invitation';
import { AccountLookup, EmailSender, InvitationEmailComposer } from '@org/collaboration-invitation';
import { createInMemoryInvitationInfrastructure } from '@org/collaboration-invitation/testing';
import {
  GetInvitationsQuery,
  GetParticipantsQuery,
  GetSharedObjectiveTreeQuery,
} from '@org/collaboration/bff';
import { createInMemoryCollaborationInfrastructure } from '@org/collaboration/testing';
import type { BusEvent } from '@org/event-bus';
import { ObjectiveRepository, TaskRepository } from '@org/objective';
import { GetObjectiveTreeQuery } from '@org/objective/bff';
import { createInMemoryObjectiveInfrastructure } from '@org/objective/testing';
import { TreeLocator } from '@org/tree-access';
import { InMemoryTreeLocator } from '@org/tree-access/testing';
import type { Role } from '@org/user';
import { InMemoryWorkflowStateStore, WorkflowStateStore } from '@org/workflow-runtime';
import request from 'supertest';
import { INVITATION_WORKFLOW_STATES, PORTS } from '../../src/adapters/ports';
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
  INVITATION_MAILER: 'memory',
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
 * branchée sur des doublures en mémoire à la place de Supabase, Gemini, Firestore et Resend. `modules`
 * ajoute des modules propres à un test (des routes qui n'existent que pour lui).
 */
export async function createTestApp(
  environmentOverrides: Record<string, string> = {},
  options: { modules?: Type[] } = {},
) {
  const objectives = createInMemoryObjectiveInfrastructure();
  const chat = createInMemoryChatInfrastructure();
  const auth = new InMemoryAuthProvider();
  const ai = new ScriptedAIProvider();
  const workflowStates = new InMemoryWorkflowStateStore();
  const akariRules = new InMemoryAkariRuleSource();
  const akariJournal = new InMemoryAkariUsageJournal();
  const clock = new ControllableClock();
  // La collaboration lit les tables des objectifs et les comptes, comme son adaptateur Supabase.
  const collaboration = createInMemoryCollaborationInfrastructure({
    tables: objectives.db,
    accounts: auth.accounts,
  });
  // Les ports du workflow d'invitation : le compte d'une adresse, la rédaction et la boîte d'envoi.
  const invitation = createInMemoryInvitationInfrastructure({ accounts: auth.accounts });
  // Où il garde l'état de ses instances, à part de celui de l'assistant.
  const invitationStates = new InMemoryWorkflowStateStore<InvitationContext>();

  // Comme le trigger de la base : chaque objectif principal reçoit sa conversation.
  objectives.db.onObjectiveCreated((row) => {
    if (!row.parentId) chat.db.createConversation(row.id, row.ownerId);
  });
  // Comme la cascade de la base : la conversation disparaît avec son objectif, ses invitations et
  // ses collaborations aussi.
  objectives.db.onObjectiveDeleted((row) => {
    chat.db.deleteConversation(row.id);
    collaboration.db.deleteObjective(row.id);
  });

  const adapters: DynamicModule = {
    module: InMemoryAdaptersModule,
    global: true,
    providers: [
      { provide: IdGenerator, useValue: new SequentialIdGenerator('id') },
      { provide: ObjectiveRepository, useValue: objectives.objectiveRepository },
      { provide: TaskRepository, useValue: objectives.taskRepository },
      { provide: GetObjectiveTreeQuery, useValue: objectives.getObjectiveTreeQuery },
      { provide: CollaborationRepository, useValue: collaboration.repository },
      // À qui est un arbre se lit dans les tables des objectifs, comme le fait l'adaptateur Supabase.
      { provide: TreeLocator, useValue: new InMemoryTreeLocator(objectives.db) },
      { provide: AccountLookup, useValue: invitation.accountLookup },
      { provide: InvitationEmailComposer, useValue: invitation.emailComposer },
      { provide: EmailSender, useValue: invitation.emailSender },
      { provide: GetSharedObjectiveTreeQuery, useValue: collaboration.getSharedObjectiveTreeQuery },
      { provide: GetParticipantsQuery, useValue: collaboration.getParticipantsQuery },
      { provide: GetInvitationsQuery, useValue: collaboration.getInvitationsQuery },
      { provide: AuthProvider, useValue: auth },
      { provide: GetConversationsQuery, useValue: chat.getConversationsQuery },
      { provide: AddMessageCommand, useValue: chat.addMessageCommand },
      { provide: InteractiveAIProvider, useValue: ai },
      { provide: WorkflowStateStore, useValue: workflowStates },
      { provide: INVITATION_WORKFLOW_STATES, useValue: invitationStates },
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
   * Tout ce que l'application publie, dans l'ordre. Les événements ne sont pas doublés : ils passent par
   * l'émetteur de NestJS et ses vrais handlers, que cette écoute ne remplace pas.
   */
  const published: BusEvent[] = [];
  app.get(EventEmitter2).onAny((_type, event: BusEvent) => void published.push(event));

  /**
   * Attendre que l'assistant ait sauvegardé ses transitions et publié leurs événements. Ce que les
   * handlers en font ensuite (compter un tour, journaliser une panne) n'est pas attendu ici : un test
   * attend l'effet qu'il vérifie (`vi.waitFor`).
   */
  const settle = () => app.get(SendMessageToAIWorkflow).idle();

  /**
   * Créer une personne et rendre de quoi appeler l'API en son nom. Sans `roles`, elle a `standard`
   * comme tout nouveau compte ; `[]` donne un compte sans rôle. Sans `displayName`, son nom affiché
   * est son adresse.
   */
  const signIn = (email: string, roles?: readonly Role[], profile: { displayName?: string } = {}) => {
    const { id, accessToken } = auth.seedAccount(email, 'secret123', { ...profile, roles });
    // Le trigger de la base ne crée jamais de compte sans rôle : on les lui retire ensuite.
    if (roles?.length === 0) auth.setRoles(email, []);
    return { id, accessToken, authorization: `Bearer ${accessToken}` };
  };

  return {
    app,
    http,
    signIn,
    objectives,
    collaboration,
    invitation,
    chat,
    auth,
    ai,
    workflowStates,
    invitationStates,
    published,
    akariRules,
    akariJournal,
    clock,
    settle,
    close: () => app.close(),
  };
}

export type TestApp = Awaited<ReturnType<typeof createTestApp>>;

import type { DynamicModule, Provider } from '@nestjs/common';
import { Module } from '@nestjs/common';
import { InteractiveAIProvider } from '@org/ai';
import {
  AkariRuleSource,
  AkariUsageJournal,
  Clock,
  InMemoryAkariRuleSource,
  InMemoryAkariUsageJournal,
  SystemClock,
} from '@org/akari-access';
import { AuthProvider } from '@org/auth';
import { Authorization, InMemoryAuthorization } from '@org/authorization';
import { AddMessageCommand, GetConversationsQuery } from '@org/chat';
import { IdGenerator, UuidIdGenerator } from '@org/chore';
import { EmailSender, InMemoryEmailSender } from '@org/email';
import {
  FirebaseAkariRuleSource,
  FirebaseAkariUsageJournal,
  FirebaseClientDataAccess,
  FirebaseWorkflowStateStore,
} from '@org/firebase';
import { createGeminiInteractionsClient, GeminiInteractiveAIProvider } from '@org/gemini';
import { AddInvitationCommand, GetInvitationQuery, RemoveInvitationCommand } from '@org/invitation';
import { DeletedObjectives, IsMainObjectiveQuery, ObjectiveRepository, TaskRepository } from '@org/objective';
import { GetObjectiveTreeQuery } from '@org/objective/bff';
import { OpenFgaAuthorization } from '@org/openfga';
import { ResendEmailSender } from '@org/resend';
import {
  SupabaseAddMessageCommand,
  SupabaseAuthServices,
  SupabaseClientDataAccess,
  SupabaseDeletedObjectives,
  SupabaseGetAllMessagesQuery,
  SupabaseGetObjectiveTreeQuery,
  SupabaseAddInvitationCommand,
  SupabaseGetInvitationQuery,
  SupabaseRemoveInvitationCommand,
  SupabaseGetUserByEmailQuery,
  SupabaseIsMainObjectiveQuery,
  SupabaseObjectiveRepository,
  SupabaseTaskRepository,
} from '@org/supabase';
import { GetUserByEmailQuery } from '@org/user';
import { InMemoryWorkflowStateStore, WorkflowStateStore } from '@org/workflow-runtime';
import type { Environment } from '../config/environment';
import { PORTS } from './ports';

@Module({})
export class ProductionAdaptersModule {
  /** Les ports branchés sur Supabase, Gemini, Firestore, OpenFGA et Resend, d'après la configuration. */
  static register(environment: Environment): DynamicModule {
    const supabase: Provider = {
      provide: SupabaseClientDataAccess,
      useFactory: () =>
        new SupabaseClientDataAccess({
          url: environment.SUPABASE_URL,
          publishableKey: environment.SUPABASE_PUBLISHABLE_KEY,
          secretKey: environment.SUPABASE_SECRET_KEY,
        }),
    };

    const fromSupabase = <T>(
      provide: abstract new (...args: never[]) => T,
      build: (client: SupabaseClientDataAccess) => T,
    ): Provider => ({
      provide,
      useFactory: build,
      inject: [SupabaseClientDataAccess],
    });

    // Firestore n'est ouvert que si quelque chose y vit : tout en mémoire, aucun projet n'est requis.
    let firebaseClient: FirebaseClientDataAccess | undefined;
    const firebase = () =>
      (firebaseClient ??= new FirebaseClientDataAccess({
        projectId: environment.FIREBASE_PROJECT_ID as string,
        clientEmail: environment.FIREBASE_CLIENT_EMAIL,
        privateKey: environment.FIREBASE_PRIVATE_KEY,
        databaseId: environment.FIREBASE_DATABASE_ID,
      }));
    const akariInMemory = environment.AKARI_ACCESS_STORE === 'memory';

    return {
      module: ProductionAdaptersModule,
      global: true,
      providers: [
        supabase,
        { provide: IdGenerator, useFactory: () => new UuidIdGenerator() },
        fromSupabase(ObjectiveRepository, (client) => new SupabaseObjectiveRepository(client)),
        fromSupabase(TaskRepository, (client) => new SupabaseTaskRepository(client)),
        fromSupabase(IsMainObjectiveQuery, (client) => new SupabaseIsMainObjectiveQuery(client)),
        fromSupabase(DeletedObjectives, (client) => new SupabaseDeletedObjectives(client)),
        fromSupabase(GetObjectiveTreeQuery, (client) => new SupabaseGetObjectiveTreeQuery(client)),
        fromSupabase(GetUserByEmailQuery, (client) => new SupabaseGetUserByEmailQuery(client)),
        fromSupabase(AddInvitationCommand, (client) => new SupabaseAddInvitationCommand(client)),
        fromSupabase(GetInvitationQuery, (client) => new SupabaseGetInvitationQuery(client)),
        fromSupabase(RemoveInvitationCommand, (client) => new SupabaseRemoveInvitationCommand(client)),
        fromSupabase(AuthProvider, (client) => new SupabaseAuthServices(client)),
        fromSupabase(GetConversationsQuery, (client) => new SupabaseGetAllMessagesQuery(client)),
        fromSupabase(AddMessageCommand, (client) => new SupabaseAddMessageCommand(client)),
        {
          provide: InteractiveAIProvider,
          useFactory: () =>
            new GeminiInteractiveAIProvider(createGeminiInteractionsClient(environment.GEMINI_API_KEY), {
              model: environment.GEMINI_MODEL,
            }),
        },
        {
          provide: WorkflowStateStore,
          useFactory: () =>
            environment.WORKFLOW_STATE_STORE === 'memory'
              ? new InMemoryWorkflowStateStore()
              : new FirebaseWorkflowStateStore(firebase()),
        },
        { provide: Clock, useFactory: () => new SystemClock() },
        // Les droits d'Akari (docs/adr/0009-droits-akari.md). En mémoire, pour le développement : les
        // règles de départ, et un journal perdu au redémarrage.
        {
          provide: AkariRuleSource,
          useFactory: () =>
            akariInMemory ? new InMemoryAkariRuleSource() : new FirebaseAkariRuleSource(firebase()),
        },
        {
          provide: AkariUsageJournal,
          useFactory: () =>
            akariInMemory ? new InMemoryAkariUsageJournal() : new FirebaseAkariUsageJournal(firebase()),
        },
        // L'autorisation (docs/adr/0015-openfga-decide-de-l-acces.md). Sans OpenFGA, rien n'est accordé :
        // tout ce qui demande une permission est refusé.
        {
          provide: Authorization,
          useFactory: () =>
            environment.FGA_API_URL
              ? new OpenFgaAuthorization({
                  apiUrl: environment.FGA_API_URL,
                  storeId: environment.FGA_STORE_ID as string,
                  modelId: environment.FGA_MODEL_ID as string,
                  apiToken: environment.FGA_API_TOKEN,
                })
              : new InMemoryAuthorization(),
        },
        // En mémoire, pour le développement : aucun e-mail ne part.
        {
          provide: EmailSender,
          useFactory: () =>
            environment.EMAIL_SENDER === 'memory'
              ? new InMemoryEmailSender()
              : new ResendEmailSender({
                  apiKey: environment.RESEND_API_KEY as string,
                  from: environment.EMAIL_FROM as string,
                }),
        },
      ],
      exports: [...PORTS],
    };
  }
}

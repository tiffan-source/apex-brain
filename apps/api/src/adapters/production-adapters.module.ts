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
import { AddMessageCommand, GetConversationsQuery } from '@org/chat';
import { IdGenerator, UuidIdGenerator } from '@org/chore';
import { CollaborationRepository } from '@org/collaboration';
import type { InvitationContext } from '@org/collaboration-invitation';
import {
  AccountLookup,
  EmailSender,
  InMemoryEmailSender,
  InMemoryInvitationEmailComposer,
  InvitationEmailComposer,
} from '@org/collaboration-invitation';
import {
  GetInvitationsQuery,
  GetParticipantsQuery,
  GetSharedObjectiveTreeQuery,
} from '@org/collaboration/bff';
import {
  FirebaseAkariRuleSource,
  FirebaseAkariUsageJournal,
  FirebaseClientDataAccess,
  FirebaseInvitationEmailComposer,
  FirebaseInvitationStateStore,
  FirebaseWorkflowStateStore,
} from '@org/firebase';
import { createGeminiInteractionsClient, GeminiInteractiveAIProvider } from '@org/gemini';
import { ObjectiveRepository, TaskRepository } from '@org/objective';
import { GetObjectiveTreeQuery } from '@org/objective/bff';
import { ResendEmailSender } from '@org/resend';
import {
  SupabaseAddMessageCommand,
  SupabaseAuthServices,
  SupabaseClientDataAccess,
  SupabaseCollaborationRepository,
  SupabaseGetAllMessagesQuery,
  SupabaseGetInvitationsQuery,
  SupabaseGetObjectiveTreeQuery,
  SupabaseGetParticipantsQuery,
  SupabaseGetSharedObjectiveTreeQuery,
  SupabaseAccountLookup,
  SupabaseObjectiveRepository,
  SupabaseTaskRepository,
  SupabaseTreeLocator,
} from '@org/supabase';
import { TreeLocator } from '@org/tree-access';
import { InMemoryWorkflowStateStore, WorkflowStateStore } from '@org/workflow-runtime';
import type { Environment } from '../config/environment';
import { INVITATION_WORKFLOW_STATES, PORTS } from './ports';

@Module({})
export class ProductionAdaptersModule {
  /** Les ports branchés sur Supabase, Gemini, Firestore et Resend, d'après la configuration. */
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
    const workflowStatesInMemory = environment.WORKFLOW_STATE_STORE === 'memory';
    const akariInMemory = environment.AKARI_ACCESS_STORE === 'memory';
    const invitationsInMemory = environment.INVITATION_MAILER === 'memory';

    return {
      module: ProductionAdaptersModule,
      global: true,
      providers: [
        supabase,
        { provide: IdGenerator, useFactory: () => new UuidIdGenerator() },
        fromSupabase(ObjectiveRepository, (client) => new SupabaseObjectiveRepository(client)),
        fromSupabase(TaskRepository, (client) => new SupabaseTaskRepository(client)),
        fromSupabase(GetObjectiveTreeQuery, (client) => new SupabaseGetObjectiveTreeQuery(client)),
        // La collaboration (docs/adr/0012-collaboration-sur-un-objectif.md) : ses données, dans Supabase.
        fromSupabase(CollaborationRepository, (client) => new SupabaseCollaborationRepository(client)),
        fromSupabase(
          GetSharedObjectiveTreeQuery,
          (client) => new SupabaseGetSharedObjectiveTreeQuery(client),
        ),
        fromSupabase(GetParticipantsQuery, (client) => new SupabaseGetParticipantsQuery(client)),
        fromSupabase(GetInvitationsQuery, (client) => new SupabaseGetInvitationsQuery(client)),
        // La place d'une personne sur un arbre (libs/tree-access) : à qui est l'arbre, lu dans les tables
        // des objectifs. Le droit qu'elle y a reçu se lit dans le dépôt de la collaboration (`TreeAccessModule`).
        fromSupabase(TreeLocator, (client) => new SupabaseTreeLocator(client)),
        // Les ports du workflow d'invitation. Le compte d'une adresse, dans Supabase. L'e-mail : rédigé
        // d'après son modèle dans Firestore et envoyé tel quel par Resend, ou une rédaction fixe et une
        // boîte d'envoi en mémoire pour le développement (rien ne part). La configuration a vérifié au
        // démarrage que l'envoi réel a tout ce qu'il lui faut.
        fromSupabase(AccountLookup, (client) => new SupabaseAccountLookup(client)),
        {
          provide: InvitationEmailComposer,
          useFactory: () =>
            invitationsInMemory
              ? new InMemoryInvitationEmailComposer()
              : new FirebaseInvitationEmailComposer(firebase()),
        },
        {
          provide: EmailSender,
          useFactory: () =>
            invitationsInMemory
              ? new InMemoryEmailSender()
              : new ResendEmailSender({
                  apiKey: environment.RESEND_API_KEY as string,
                  from: environment.INVITATION_EMAIL_FROM as string,
                }),
        },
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
        // L'état des workflows (`WORKFLOW_STATE_STORE`) : chacun a son stockage, dans Firestore ou en
        // mémoire. Celui d'une instance terminée y reste : en mémoire, sa trace s'arrête au redémarrage.
        {
          provide: WorkflowStateStore,
          useFactory: () =>
            workflowStatesInMemory
              ? new InMemoryWorkflowStateStore()
              : new FirebaseWorkflowStateStore(firebase()),
        },
        {
          provide: INVITATION_WORKFLOW_STATES,
          useFactory: () =>
            workflowStatesInMemory
              ? new InMemoryWorkflowStateStore<InvitationContext>()
              : new FirebaseInvitationStateStore(firebase()),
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
      ],
      exports: [...PORTS],
    };
  }
}

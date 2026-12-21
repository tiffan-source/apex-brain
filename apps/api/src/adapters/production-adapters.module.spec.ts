import { Test } from '@nestjs/testing';
import { AkariRuleSource, AkariUsageJournal } from '@org/akari-access';
import {
  EmailSender,
  InMemoryEmailSender,
  InMemoryInvitationEmailComposer,
  InvitationEmailComposer,
} from '@org/collaboration-invitation';
import {
  FirebaseAkariRuleSource,
  FirebaseAkariUsageJournal,
  FirebaseInvitationEmailComposer,
  FirebaseInvitationStateStore,
  FirebaseWorkflowStateStore,
} from '@org/firebase';
import { ResendEmailSender } from '@org/resend';
import { InMemoryWorkflowStateStore, WorkflowStateStore } from '@org/workflow-runtime';
import { loadEnvironment } from '../config/environment';
import { INVITATION_WORKFLOW_STATES } from './ports';
import { ProductionAdaptersModule } from './production-adapters.module';

/** Les adaptateurs de production, construits d'après cette configuration. Rien n'est appelé sur le réseau. */
const adaptersFor = async (configuration: Record<string, string>) => {
  const environment = loadEnvironment({
    SUPABASE_URL: 'http://supabase.test',
    SUPABASE_PUBLISHABLE_KEY: 'publishable',
    SUPABASE_SECRET_KEY: 'secret',
    GEMINI_API_KEY: 'gemini',
    INVITATION_MAILER: 'memory',
    ...configuration,
  });

  return Test.createTestingModule({ imports: [ProductionAdaptersModule.register(environment)] }).compile();
};

describe("Adaptateurs de production : où vivent les droits d'Akari", () => {
  it('AKARI_ACCESS_STORE=memory : les règles de départ et un journal vide, sans Firestore', async () => {
    const adapters = await adaptersFor({ WORKFLOW_STATE_STORE: 'memory', AKARI_ACCESS_STORE: 'memory' });

    await expect(adapters.get(AkariRuleSource).forRoles(['standard', 'premium', 'admin'])).resolves.toEqual({
      standard: { messageLimit: 3, window: 'total' },
      premium: { messageLimit: null, window: 'total' },
      admin: { messageLimit: null, window: 'total' },
    });
    await expect(adapters.get(AkariUsageJournal).countSince('alice', null)).resolves.toBe(0);
  });

  it("AKARI_ACCESS_STORE=firestore, la valeur par défaut : les règles et le journal de Firestore, quel que soit le choix fait pour l'état des workflows", async () => {
    const adapters = await adaptersFor({ WORKFLOW_STATE_STORE: 'memory', FIREBASE_PROJECT_ID: 'apex-test' });

    expect(adapters.get(AkariRuleSource)).toBeInstanceOf(FirebaseAkariRuleSource);
    expect(adapters.get(AkariUsageJournal)).toBeInstanceOf(FirebaseAkariUsageJournal);
    expect(adapters.get(WorkflowStateStore)).toBeInstanceOf(InMemoryWorkflowStateStore);
  });
});

describe("Adaptateurs de production : où vit l'état des workflows", () => {
  it('WORKFLOW_STATE_STORE=firestore, la valeur par défaut : chaque workflow a son stockage dans Firestore, où reste la trace de ses instances terminées', async () => {
    const adapters = await adaptersFor({ FIREBASE_PROJECT_ID: 'apex-test' });

    expect(adapters.get(WorkflowStateStore)).toBeInstanceOf(FirebaseWorkflowStateStore);
    expect(adapters.get(INVITATION_WORKFLOW_STATES)).toBeInstanceOf(FirebaseInvitationStateStore);
  });

  it('WORKFLOW_STATE_STORE=memory : deux stockages en mémoire, un par workflow, sans Firestore', async () => {
    const adapters = await adaptersFor({ WORKFLOW_STATE_STORE: 'memory', AKARI_ACCESS_STORE: 'memory' });
    const assistantStates = adapters.get(WorkflowStateStore);
    const invitationStates = adapters.get(INVITATION_WORKFLOW_STATES);

    expect(assistantStates).toBeInstanceOf(InMemoryWorkflowStateStore);
    expect(invitationStates).toBeInstanceOf(InMemoryWorkflowStateStore);
    // L'état d'une invitation ne se mêle pas à celui d'une conversation.
    expect(invitationStates).not.toBe(assistantStates);
  });
});

describe("Adaptateurs de production : l'envoi des e-mails d'invitation", () => {
  const withoutFirestore = { WORKFLOW_STATE_STORE: 'memory', AKARI_ACCESS_STORE: 'memory' };

  it('INVITATION_MAILER=memory : une rédaction fixe et une boîte d’envoi en mémoire, rien ne part', async () => {
    const adapters = await adaptersFor({ ...withoutFirestore, INVITATION_MAILER: 'memory' });
    const composer = adapters.get(InvitationEmailComposer);
    const sender = adapters.get(EmailSender);

    const composed = await composer.compose({
      invitedBy: { name: 'Alice', email: 'alice@apex.test' },
      objectiveTitle: 'Courir un marathon',
    });
    await sender.send({ to: 'nouveau@apex.test', ...composed });

    expect(composer).toBeInstanceOf(InMemoryInvitationEmailComposer);
    expect(sender).toBeInstanceOf(InMemoryEmailSender);
    expect((sender as InMemoryEmailSender).outbox).toHaveLength(1);
  });

  it('INVITATION_MAILER=resend, la valeur par défaut : le modèle de Firestore, envoyé par Resend avec sa clé et son expéditeur', async () => {
    const adapters = await adaptersFor({
      ...withoutFirestore,
      INVITATION_MAILER: 'resend',
      FIREBASE_PROJECT_ID: 'apex-test',
      RESEND_API_KEY: 're_test',
      INVITATION_EMAIL_FROM: 'Apex <invitations@apex.test>',
    });

    expect(adapters.get(InvitationEmailComposer)).toBeInstanceOf(FirebaseInvitationEmailComposer);
    expect(adapters.get(EmailSender)).toBeInstanceOf(ResendEmailSender);
  });
});

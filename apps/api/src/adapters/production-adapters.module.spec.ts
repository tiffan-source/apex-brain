import { Test } from '@nestjs/testing';
import { AkariRuleSource, AkariUsageJournal } from '@org/akari-access';
import { Authorization } from '@org/authorization';
import { EmailSender, InMemoryEmailSender } from '@org/email';
import { FirebaseAkariRuleSource, FirebaseAkariUsageJournal } from '@org/firebase';
import { OpenFgaAuthorization } from '@org/openfga';
import { ResendEmailSender } from '@org/resend';
import { InMemoryWorkflowStateStore, WorkflowStateStore } from '@org/workflow-runtime';
import { loadEnvironment } from '../config/environment';
import { ProductionAdaptersModule } from './production-adapters.module';

/** Les adaptateurs de production, construits d'après cette configuration. Rien n'est appelé sur le réseau. */
const adaptersFor = async (configuration: Record<string, string>) => {
  const environment = loadEnvironment({
    SUPABASE_URL: 'http://supabase.test',
    SUPABASE_PUBLISHABLE_KEY: 'publishable',
    SUPABASE_SECRET_KEY: 'secret',
    GEMINI_API_KEY: 'gemini',
    EMAIL_SENDER: 'memory',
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

describe('Adaptateurs de production : qui décide des accès', () => {
  const inMemory = { WORKFLOW_STATE_STORE: 'memory', AKARI_ACCESS_STORE: 'memory' };

  it('OpenFGA, dès que son adresse est donnée', async () => {
    const adapters = await adaptersFor({
      ...inMemory,
      FGA_API_URL: 'http://openfga.test',
      FGA_STORE_ID: '01ARZ3NDEKTSV4RRFFQ69G5FAV',
      FGA_MODEL_ID: '01ARZ3NDEKTSV4RRFFQ69G5FAW',
    });

    expect(adapters.get(Authorization)).toBeInstanceOf(OpenFgaAuthorization);
  });

  it("sans OpenFGA, l'accès est refusé à tous, même à qui vient de créer l'objectif", async () => {
    const adapters = await adaptersFor(inMemory);
    await adapters.get(Authorization).writeRelationship({
      userId: 'alice',
      relation: 'owner',
      resource: { type: 'objective', id: 'o1' },
    });

    await expect(
      adapters.get(Authorization).check({
        userId: 'alice',
        relation: 'can_view_participants',
        resource: { type: 'objective', id: 'o1' },
      }),
    ).resolves.toBe(false);
  });
});

describe("Adaptateurs de production : l'envoi des e-mails", () => {
  const inMemory = { WORKFLOW_STATE_STORE: 'memory', AKARI_ACCESS_STORE: 'memory' };

  it("Resend, ou la mémoire, d'où rien ne part", async () => {
    const withResend = await adaptersFor({
      ...inMemory,
      EMAIL_SENDER: 'resend',
      RESEND_API_KEY: 're_test',
      EMAIL_FROM: 'Apex <apex@apex.test>',
      WEB_APP_URL: 'https://apex.test',
    });
    expect(withResend.get(EmailSender)).toBeInstanceOf(ResendEmailSender);

    const inMemoryOnly = await adaptersFor({ ...inMemory, EMAIL_SENDER: 'memory' });
    expect(inMemoryOnly.get(EmailSender)).toBeInstanceOf(InMemoryEmailSender);
  });
});

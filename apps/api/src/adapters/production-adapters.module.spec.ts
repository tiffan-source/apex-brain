import { Test } from '@nestjs/testing';
import { AkariRuleSource, AkariUsageJournal } from '@org/akari-access';
import { FirebaseAkariRuleSource, FirebaseAkariUsageJournal } from '@org/firebase';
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

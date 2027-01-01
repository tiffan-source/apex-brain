import { createClient } from '@supabase/supabase-js';
import { Objective } from '@org/objective';
import { SupabaseDeletedObjectives } from '../lib/objectives/cleanup/deleted-objectives';
import { SupabaseObjectiveRepository } from '../lib/objectives/repositories/objective.repository';
import {
  createIntegrationAccess,
  createTestUser,
  integrationConfig,
  integrationEnabled,
  testId,
} from './supabase-test-environment';

describe.skipIf(!integrationEnabled)('Supabase — objectifs supprimés à nettoyer (intégration)', () => {
  const access = () => createIntegrationAccess();
  const objectives = () => new SupabaseObjectiveRepository(access());
  const deleted = () => new SupabaseDeletedObjectives(access());

  it('note un objectif principal supprimé, pas ses étapes ni la tentative de quelqu’un d’autre', async () => {
    const [alice, mallory] = [(await createTestUser('alice')).id, (await createTestUser('mallory')).id];
    const main = new Objective(testId('o'), 'Courir');
    const stage = new Objective(testId('s'), 'Préparer');
    stage.setParentId(main.id);
    await objectives().insert(main, alice);
    await objectives().insert(stage, alice);

    await objectives()
      .delete(main.id, mallory)
      .catch(() => undefined);
    expect(await deleted().findAll()).not.toContain(main.id);

    await objectives().delete(main.id, alice);
    const recorded = await deleted().findAll();
    expect(recorded).toContain(main.id);
    expect(recorded).not.toContain(stage.id);

    await deleted().remove(main.id);
    await deleted().remove(main.id);
    expect(await deleted().findAll()).not.toContain(main.id);
  });

  it("est fermée à la clé publique : seule l'API y accède", async () => {
    const { url, publishableKey } = integrationConfig();
    const { data, error } = await createClient(url, publishableKey)
      .from('deleted_objectives')
      .select('objective_id');

    expect(data).toBeNull();
    expect(error?.code).toBe('42501');
  });
});

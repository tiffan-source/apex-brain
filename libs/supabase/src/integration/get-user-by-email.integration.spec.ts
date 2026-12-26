import { createClient } from '@supabase/supabase-js';
import { SupabaseGetUserByEmailQuery } from '../lib/user/queries/get-user-by-email.query';
import {
  createIntegrationAccess,
  createTestUser,
  integrationConfig,
  integrationEnabled,
} from './supabase-test-environment';

describe.skipIf(!integrationEnabled)(
  'Supabase — retrouver une personne par son adresse (intégration)',
  () => {
    it("rend l'id du compte, quelle que soit la façon d'écrire l'adresse, et `null` sans compte", async () => {
      const query = new SupabaseGetUserByEmailQuery(createIntegrationAccess());
      const { id, email } = await createTestUser('Alice');

      await expect(query.execute({ email })).resolves.toEqual({ id });
      await expect(query.execute({ email: ` ${email.toUpperCase()} ` })).resolves.toEqual({ id });
      await expect(query.execute({ email: `inconnu-${email}` })).resolves.toBeNull();
    });

    it("n'est pas ouverte à une personne connectée : personne ne peut chercher qui a un compte", async () => {
      const { email, password } = await createTestUser('mallory');
      const { url, publishableKey } = integrationConfig();
      const client = createClient(url, publishableKey, { auth: { persistSession: false } });
      await client.auth.signInWithPassword({ email, password });

      const { data, error } = await client.rpc('get_user_id_by_email', { p_email: email });

      expect(data).toBeNull();
      expect(error?.code).toBe('42501');
    });
  },
);

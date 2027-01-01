import { createClient } from '@supabase/supabase-js';
import { SupabaseGetUserByEmailQuery } from '../lib/user/queries/get-user-by-email.query';
import {
  createIntegrationAccess,
  createTestUser,
  integrationConfig,
  integrationEnabled,
  testId,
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

    it("ne rend un compte qu'une fois son adresse confirmée", async () => {
      const query = new SupabaseGetUserByEmailQuery(createIntegrationAccess());
      const { url, secretKey } = integrationConfig();
      const { admin } = createClient(url, secretKey, { auth: { persistSession: false } }).auth;
      const email = `${testId('chloe')}@apex.test`;
      const { data } = await admin.createUser({ email, password: 'secret-123456', email_confirm: false });
      const id = data.user?.id as string;

      await expect(query.execute({ email })).resolves.toBeNull();

      await admin.updateUserById(id, { email_confirm: true });
      await expect(query.execute({ email })).resolves.toEqual({ id });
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

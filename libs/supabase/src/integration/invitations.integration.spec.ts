import { createClient } from '@supabase/supabase-js';
import { Invitation } from '@org/invitation';
import { SupabaseAddInvitationCommand } from '../lib/invitation/commands/add-invitation.command';
import {
  createIntegrationAccess,
  integrationConfig,
  integrationEnabled,
  testId,
} from './supabase-test-environment';

describe.skipIf(!integrationEnabled)('Supabase — invitations (intégration)', () => {
  const access = () => createIntegrationAccess();
  const add = (invitation: Invitation) => new SupabaseAddInvitationCommand(access()).execute(invitation);
  const invitationsOn = async (resourceId: string) =>
    (await access().clientInstance.from('invitations').select('*').eq('resource_id', resourceId)).data;

  it('enregistre une invitation', async () => {
    const [id, resourceId] = [testId('i'), testId('o')];

    await add(new Invitation(id, ' Bilal@Apex.test ', { type: 'objective', id: resourceId }, 'read'));

    await expect(invitationsOn(resourceId)).resolves.toEqual([
      {
        id,
        recipient_email: 'bilal@apex.test',
        resource_type: 'objective',
        resource_id: resourceId,
        access_right: 'read',
        created_at: expect.any(String),
      },
    ]);
  });

  it("n'en garde qu'une par destinataire et par ressource, même demandées en même temps", async () => {
    const resourceId = testId('o');
    const invite = (type = 'objective', email = 'bilal@apex.test') =>
      add(new Invitation(testId('i'), email, { type, id: resourceId }, 'read'));

    const outcomes = await Promise.all([invite(), invite(), invite()]);

    expect(outcomes.filter(({ added }) => added)).toHaveLength(1);

    await invite('document');
    await invite('objective', 'carole@apex.test');
    await expect(invitationsOn(resourceId)).resolves.toHaveLength(3);
  });

  it('ne prend pas un id déjà pris pour une adresse déjà invitée', async () => {
    const id = testId('i');
    await add(new Invitation(id, 'bilal@apex.test', { type: 'objective', id: testId('o') }, 'read'));

    await expect(
      add(new Invitation(id, 'bilal@apex.test', { type: 'objective', id: testId('o') }, 'read')),
    ).rejects.toThrow('Erreur insertion invitation');
  });

  it("est fermée à la clé publique : seule l'API y accède", async () => {
    const { url, publishableKey } = integrationConfig();
    const { data, error } = await createClient(url, publishableKey).from('invitations').select('id');

    expect(data).toBeNull();
    expect(error?.code).toBe('42501');
  });
});

import { createClient } from '@supabase/supabase-js';
import { Invitation } from '@org/invitation';
import { Objective } from '@org/objective';
import { SupabaseAddInvitationCommand } from '../lib/invitation/commands/add-invitation.command';
import { SupabaseRemoveInvitationCommand } from '../lib/invitation/commands/remove-invitation.command';
import { SupabaseGetInvitationQuery } from '../lib/invitation/queries/get-invitation.query';
import { SupabaseObjectiveRepository } from '../lib/objectives/repositories/objective.repository';
import {
  createIntegrationAccess,
  createTestUser,
  integrationConfig,
  integrationEnabled,
  testId,
} from './supabase-test-environment';

describe.skipIf(!integrationEnabled)('Supabase — invitations (intégration)', () => {
  let alice: string;

  beforeAll(async () => {
    alice = (await createTestUser('alice')).id;
  });

  const access = () => createIntegrationAccess();
  const objectives = () => new SupabaseObjectiveRepository(access());
  /** Un objectif d'Alice, sur lequel inviter : son id. */
  const seedObjective = async () =>
    (await objectives().insert(new Objective(testId('o'), 'Courir'), alice)).id;
  const add = (invitation: Invitation) => new SupabaseAddInvitationCommand(access()).execute(invitation);
  const invitationsOn = async (resourceId: string) =>
    (await access().clientInstance.from('invitations').select('*').eq('resource_id', resourceId)).data;

  it.each(['read', 'write'] as const)('enregistre une invitation (%s)', async (right) => {
    const [id, resourceId] = [testId('i'), await seedObjective()];

    await add(new Invitation(id, ' Bilal@Apex.test ', { type: 'objective', id: resourceId }, right));

    await expect(invitationsOn(resourceId)).resolves.toEqual([
      {
        id,
        recipient_email: 'bilal@apex.test',
        resource_type: 'objective',
        resource_id: resourceId,
        access_right: right,
        created_at: expect.any(String),
      },
    ]);
  });

  it("n'en garde qu'une par destinataire et par ressource, même demandées en même temps", async () => {
    const resourceId = await seedObjective();
    const invite = (type = 'objective', email = 'bilal@apex.test') =>
      add(new Invitation(testId('i'), email, { type, id: resourceId }, 'read'));

    const outcomes = await Promise.all([invite(), invite(), invite()]);

    expect(outcomes.filter(({ added }) => added)).toHaveLength(1);

    await invite('document');
    await invite('objective', 'carole@apex.test');
    await expect(invitationsOn(resourceId)).resolves.toHaveLength(3);
  });

  it("n'enregistre pas un droit inconnu", async () => {
    const { error } = await access()
      .clientInstance.from('invitations')
      .insert({
        id: testId('i'),
        recipient_email: 'bilal@apex.test',
        resource_type: 'objective',
        resource_id: await seedObjective(),
        access_right: 'admin',
      });

    expect(error?.code).toBe('23514');
  });

  it("garde le droit d'une invitation quand on réinvite avec un autre", async () => {
    const [id, resourceId] = [testId('i'), await seedObjective()];
    const resource = { type: 'objective', id: resourceId };
    await add(new Invitation(id, 'bilal@apex.test', resource, 'read'));

    await expect(add(new Invitation(testId('i'), 'bilal@apex.test', resource, 'write'))).resolves.toEqual({
      added: false,
      reason: 'alreadyInvited',
    });
    await expect(invitationsOn(resourceId)).resolves.toMatchObject([{ id, access_right: 'read' }]);
  });

  it('ne prend pas un id déjà pris pour une adresse déjà invitée', async () => {
    const id = testId('i');
    await add(
      new Invitation(id, 'bilal@apex.test', { type: 'objective', id: await seedObjective() }, 'read'),
    );

    await expect(
      add(new Invitation(id, 'bilal@apex.test', { type: 'objective', id: await seedObjective() }, 'read')),
    ).rejects.toThrow('Erreur insertion invitation');
  });

  it("retrouve une invitation par son id, et n'efface qu'elle", async () => {
    const [id, other, resourceId] = [testId('i'), testId('i'), await seedObjective()];
    const invitation = new Invitation(id, 'bilal@apex.test', { type: 'objective', id: resourceId }, 'read');
    const get = (invitationId: string) => new SupabaseGetInvitationQuery(access()).execute({ invitationId });
    const remove = () => new SupabaseRemoveInvitationCommand(access()).execute({ invitationId: id });
    await add(invitation);
    await add(new Invitation(other, 'carole@apex.test', { type: 'objective', id: resourceId }, 'read'));

    await expect(get(id)).resolves.toEqual(invitation);

    await remove();
    await expect(get(id)).resolves.toBeNull();
    await expect(invitationsOn(resourceId)).resolves.toMatchObject([{ id: other }]);

    // L'effacer de nouveau ne change rien.
    await expect(remove()).resolves.toBeUndefined();
  });

  it("disparaît avec son objectif, et lui seul ; une invitation tardive n'y revient pas", async () => {
    const [deleted, kept] = [await seedObjective(), await seedObjective()];
    const stage = new Objective(testId('s'), 'Préparer');
    stage.setParentId(deleted);
    await objectives().insert(stage, alice);
    const invite = (id: string, type = 'objective', email = 'bilal@apex.test') =>
      add(new Invitation(testId('i'), email, { type, id }, 'read'));
    await invite(deleted);
    await invite(deleted, 'objective', 'carole@apex.test');
    // Une autre ressource, qui porte le même id.
    await invite(deleted, 'document');
    await invite(kept);

    // Effacer une étape ne touche pas aux invitations de son objectif.
    await objectives().delete(stage.id, alice);
    await expect(invitationsOn(deleted)).resolves.toHaveLength(3);

    await objectives().delete(deleted, alice);
    await expect(invitationsOn(deleted)).resolves.toMatchObject([{ resource_type: 'document' }]);
    await expect(invitationsOn(kept)).resolves.toHaveLength(1);

    await expect(invite(deleted)).resolves.toEqual({ added: false, reason: 'resourceNotFound' });
    await expect(invitationsOn(deleted)).resolves.toHaveLength(1);
  });

  it('ne reste jamais sur un objectif supprimé en même temps', async () => {
    for (let round = 0; round < 10; round++) {
      const id = await seedObjective();

      await Promise.all([
        add(new Invitation(testId('i'), 'bilal@apex.test', { type: 'objective', id }, 'read')),
        objectives().delete(id, alice),
      ]);

      await expect(invitationsOn(id)).resolves.toEqual([]);
    }
  });

  it("est fermée à la clé publique : seule l'API y accède", async () => {
    const { url, publishableKey } = integrationConfig();
    const { data, error } = await createClient(url, publishableKey).from('invitations').select('id');

    expect(data).toBeNull();
    expect(error?.code).toBe('42501');
  });
});

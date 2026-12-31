import type {
  ObjectiveInvitationAcceptFailedEvent,
  ObjectiveInvitationFailedEvent,
  ObjectiveInvitationSucceededEvent,
} from '@org/objective-invitation';
import { seedObjective } from '@org/objective/testing';
import { recordEvents } from '../support/published-events';
import type { TestApp } from '../support/test-app';
import { createTestApp } from '../support/test-app';

/**
 * Alice supprime un objectif où une invitation attend (étape 15a). Les invitations sont en mémoire et imitent la base ;
 * la cascade elle-même se teste contre Supabase, dans `libs/supabase` (`invitations.integration`).
 */
describe('v2 — supprimer un objectif efface ses invitations (e2e)', () => {
  let t: TestApp;
  let alice: ReturnType<TestApp['signIn']>;
  let bilal: ReturnType<TestApp['signIn']>;

  beforeEach(async () => {
    t = await createTestApp();
    alice = t.signIn('alice@apex.test', ['premium']);
    bilal = t.signIn('bilal@apex.test');
    for (const id of ['tournoi', 'voyage']) {
      seedObjective(t.objectives.db, { id, ownerId: alice.id });
      t.authorization.grant({
        userId: alice.id,
        relation: 'can_invite',
        resource: { type: 'objective', id },
      });
    }
  });

  afterEach(() => t.close());

  const invite = (objectiveId: string) =>
    t
      .http()
      .post(`/v2/objectives/${objectiveId}/invitations`)
      .set('Authorization', alice.authorization)
      .send({ email: 'bilal@apex.test', right: 'read' });
  const deleteObjective = (id: string) =>
    t.http().delete(`/v2/objectives/${id}`).set('Authorization', alice.authorization);
  const accept = (invitationId: string) =>
    t.http().post(`/v2/invitations/${invitationId}/accept`).set('Authorization', bilal.authorization);

  it("l'invitation disparaît et ne s'accepte plus ; celle de l'autre objectif attend toujours", async () => {
    const invited = recordEvents<ObjectiveInvitationSucceededEvent>(t.app, 'objective-invitation.succeeded');
    const refused = recordEvents<ObjectiveInvitationAcceptFailedEvent>(
      t.app,
      'objective-invitation.accept.failed',
    );
    const accepted = recordEvents(t.app, 'objective-invitation.accept.succeeded');
    for (const [index, id] of ['tournoi', 'voyage'].entries()) {
      await invite(id);
      await vi.waitFor(() => expect(invited).toHaveLength(index + 1));
    }
    const [tournoi, voyage] = invited.map(({ payload }) => payload.invitationId);

    expect((await deleteObjective('tournoi')).status).toBe(204);

    expect(t.invitations.invitations).toMatchObject([{ id: voyage }]);
    expect((await accept(tournoi)).status).toBe(202);
    await vi.waitFor(() => expect(refused).toHaveLength(1));
    expect(refused[0].payload).toMatchObject({ invitationId: tournoi, code: 'INVITATION_NOT_FOUND' });

    await accept(voyage);
    await vi.waitFor(() => expect(accepted).toHaveLength(1));
  });

  it("une demande d'inviter encore en cours ne fait pas revenir d'invitation", async () => {
    const failed = recordEvents<ObjectiveInvitationFailedEvent>(t.app, 'objective-invitation.failed');
    const add = t.invitations.execute.bind(t.invitations);
    let release: () => void = () => undefined;
    const blocked = new Promise<void>((resolve) => (release = resolve));
    const adding = vi.spyOn(t.invitations, 'execute').mockImplementation(async (invitation) => {
      await blocked;
      return add(invitation);
    });

    // Toutes les vérifications sont passées : il ne reste qu'à enregistrer.
    await invite('tournoi');
    await vi.waitFor(() => expect(adding).toHaveBeenCalled());
    expect((await deleteObjective('tournoi')).status).toBe(204);
    release();

    await vi.waitFor(() => expect(failed).toHaveLength(1));
    expect(failed[0].payload).toMatchObject({ objectiveId: 'tournoi', code: 'OBJECTIVE_NOT_FOUND' });
    expect(t.invitations.invitations).toEqual([]);
  });
});

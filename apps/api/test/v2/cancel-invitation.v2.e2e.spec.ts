import { Invitation } from '@org/invitation';
import type {
  ObjectiveInvitationCancelFailedEvent,
  ObjectiveInvitationCancelSucceededEvent,
} from '@org/objective-invitation';
import { seedObjective } from '@org/objective/testing';
import { invitationRequestResponseSchema } from '../../src/objective-invitation/objective-invitation.schemas';
import { recordEvents } from '../support/published-events';
import type { TestApp } from '../support/test-app';
import { createTestApp } from '../support/test-app';

/**
 * La route, sur l'autorisation en mémoire. Qui peut annuler, et ce que devient l'invitation ensuite, se testent
 * contre un vrai OpenFGA dans `test/integration/objective-invitation…`.
 */
describe('v2 — annuler une invitation (e2e)', () => {
  let t: TestApp;
  let alice: ReturnType<TestApp['signIn']>;

  beforeEach(async () => {
    t = await createTestApp();
    alice = t.signIn('alice@apex.test');
    for (const id of ['o1', 'o2']) {
      seedObjective(t.objectives.db, { id, ownerId: alice.id });
      t.authorization.grant({
        userId: alice.id,
        relation: 'can_invite',
        resource: { type: 'objective', id },
      });
    }
    await t.invitations.execute(
      new Invitation('i1', 'bilal@apex.test', { type: 'objective', id: 'o1' }, 'read'),
    );
  });

  afterEach(() => t.close());

  const cancel = (who: { authorization: string }, objectiveId = 'o1') =>
    t.http().delete(`/v2/objectives/${objectiveId}/invitations/i1`).set('Authorization', who.authorization);

  it("prend la demande d'un compte standard, puis annonce l'annulation (cancelInvitation)", async () => {
    const succeeded = recordEvents<ObjectiveInvitationCancelSucceededEvent>(
      t.app,
      'objective-invitation.cancel.succeeded',
    );

    const response = await cancel(alice);

    expect(response.status).toBe(202);
    const { requestId } = invitationRequestResponseSchema.strict().parse(response.body);
    await vi.waitFor(() => expect(succeeded).toHaveLength(1));
    expect(succeeded[0].payload).toEqual({
      requestId,
      userId: alice.id,
      invitationId: 'i1',
      objectiveId: 'o1',
    });
    expect(t.invitations.invitations).toEqual([]);
  });

  it("répond aussi 202 depuis un autre objectif : seul l'événement dit l'échec", async () => {
    const failed = recordEvents<ObjectiveInvitationCancelFailedEvent>(
      t.app,
      'objective-invitation.cancel.failed',
    );

    const response = await cancel(alice, 'o2');

    expect(response.status).toBe(202);
    await vi.waitFor(() => expect(failed).toHaveLength(1));
    expect(failed[0].payload).toMatchObject({
      requestId: response.body.requestId,
      code: 'INVITATION_NOT_FOUND',
    });
    expect(t.invitations.invitations).toHaveLength(1);
  });

  it('répond 404 OBJECTIVE_NOT_FOUND à qui ne peut pas inviter sur cet objectif', async () => {
    const response = await cancel(t.signIn('bilal@apex.test', ['premium']));

    expect(response.status).toBe(404);
    expect(response.body.error.code).toBe('OBJECTIVE_NOT_FOUND');
    expect(t.invitations.invitations).toHaveLength(1);
  });

  it('demande une connexion (401 UNAUTHENTICATED)', async () => {
    const response = await t.http().delete('/v2/objectives/o1/invitations/i1');

    expect(response.status).toBe(401);
    expect(response.body.error.code).toBe('UNAUTHENTICATED');
  });
});

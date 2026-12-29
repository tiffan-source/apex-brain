import { Invitation } from '@org/invitation';
import type {
  ObjectiveInvitationAcceptFailedEvent,
  ObjectiveInvitationAcceptSucceededEvent,
  ObjectiveInvitationDeclineSucceededEvent,
} from '@org/objective-invitation';
import { seedObjective } from '@org/objective/testing';
import { invitationRequestResponseSchema } from '../../src/objective-invitation/objective-invitation.schemas';
import { recordEvents } from '../support/published-events';
import type { TestApp } from '../support/test-app';
import { createTestApp } from '../support/test-app';

/**
 * La route, sur l'autorisation en mémoire. Ce qu'un collaborateur peut faire ensuite se teste contre un vrai
 * OpenFGA dans `test/integration/objective-invitation…`.
 */
describe('v2 — répondre à une invitation (e2e)', () => {
  let t: TestApp;

  beforeEach(async () => {
    t = await createTestApp();
    seedObjective(t.objectives.db, { id: 'o1', ownerId: 'alice' });
    await t.invitations.execute(
      new Invitation('i1', 'bilal@apex.test', { type: 'objective', id: 'o1' }, 'read'),
    );
  });

  afterEach(() => t.close());

  const answer = (gesture: 'accept' | 'decline', who: { authorization: string }) =>
    t.http().post(`/v2/invitations/i1/${gesture}`).set('Authorization', who.authorization);

  it("prend la demande d'un compte standard, puis annonce la collaboration (acceptInvitation)", async () => {
    const succeeded = recordEvents<ObjectiveInvitationAcceptSucceededEvent>(
      t.app,
      'objective-invitation.accept.succeeded',
    );
    const bilal = t.signIn('bilal@apex.test');

    const response = await answer('accept', bilal);

    expect(response.status).toBe(202);
    const { requestId } = invitationRequestResponseSchema.strict().parse(response.body);
    await vi.waitFor(() => expect(succeeded).toHaveLength(1));
    expect(succeeded[0].payload).toEqual({
      requestId,
      userId: bilal.id,
      invitationId: 'i1',
      objectiveId: 'o1',
    });
    expect(t.invitations.invitations).toEqual([]);
  });

  it("prend le refus d'un compte standard, puis l'annonce (declineInvitation)", async () => {
    const succeeded = recordEvents<ObjectiveInvitationDeclineSucceededEvent>(
      t.app,
      'objective-invitation.decline.succeeded',
    );
    const bilal = t.signIn('bilal@apex.test');

    const response = await answer('decline', bilal);

    expect(response.status).toBe(202);
    const { requestId } = invitationRequestResponseSchema.strict().parse(response.body);
    await vi.waitFor(() => expect(succeeded).toHaveLength(1));
    expect(succeeded[0].payload).toEqual({
      requestId,
      userId: bilal.id,
      invitationId: 'i1',
      objectiveId: 'o1',
    });
    expect(t.invitations.invitations).toEqual([]);
  });

  it("répond aussi 202 à qui n'est pas l'invité : seul l'événement dit le refus", async () => {
    const failed = recordEvents<ObjectiveInvitationAcceptFailedEvent>(
      t.app,
      'objective-invitation.accept.failed',
    );

    const response = await answer('accept', t.signIn('carole@apex.test'));

    expect(response.status).toBe(202);
    await vi.waitFor(() => expect(failed).toHaveLength(1));
    expect(failed[0].payload).toMatchObject({
      requestId: response.body.requestId,
      code: 'INVITATION_NOT_FOUND',
    });
    expect(t.invitations.invitations).toHaveLength(1);
  });

  it.each(['accept', 'decline'])('%s demande une connexion (401 UNAUTHENTICATED)', async (gesture) => {
    const response = await t.http().post(`/v2/invitations/i1/${gesture}`);

    expect(response.status).toBe(401);
    expect(response.body.error.code).toBe('UNAUTHENTICATED');
  });
});

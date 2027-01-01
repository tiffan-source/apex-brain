import type {
  ObjectiveInvitationFailedEvent,
  ObjectiveInvitationSucceededEvent,
} from '@org/objective-invitation';
import { seedObjective } from '@org/objective/testing';
import { invitationRequestResponseSchema } from '../../src/objective-invitation/objective-invitation.schemas';
import { recordEvents } from '../support/published-events';
import type { TestApp } from '../support/test-app';
import { createTestApp } from '../support/test-app';

/**
 * La route, sur l'autorisation en mémoire : ce qu'elle refuse elle-même, et ce qu'elle laisse aux événements.
 * Qui peut inviter se teste contre un vrai OpenFGA dans `test/integration/objective-invitation…`.
 */
describe('v2 — inviter sur un objectif (e2e)', () => {
  let t: TestApp;
  let alice: ReturnType<TestApp['signIn']>;

  beforeEach(async () => {
    t = await createTestApp();
    alice = t.signIn('alice@apex.test', ['premium']);
    seedObjective(t.objectives.db, { id: 'o1', ownerId: alice.id });
    grantInvite(alice.id);
  });

  afterEach(() => t.close());

  const grantInvite = (userId: string) =>
    t.authorization.grant({ userId, relation: 'can_invite', resource: { type: 'objective', id: 'o1' } });

  const invite = (
    who: { authorization: string },
    body: object = { email: 'bilal@apex.test', right: 'read' },
  ) => t.http().post('/v2/objectives/o1/invitations').set('Authorization', who.authorization).send(body);

  it("prend la demande, puis annonce l'invitation faite (inviteToObjective)", async () => {
    const succeeded = recordEvents<ObjectiveInvitationSucceededEvent>(
      t.app,
      'objective-invitation.succeeded',
    );

    const response = await invite(alice);

    expect(response.status).toBe(202);
    const { requestId } = invitationRequestResponseSchema.strict().parse(response.body);
    await vi.waitFor(() => expect(succeeded).toHaveLength(1));
    expect(succeeded[0].payload).toEqual({
      requestId,
      userId: alice.id,
      objectiveId: 'o1',
      invitationId: t.invitations.invitations[0].id,
    });
    expect(t.invitations.invitations).toMatchObject([
      { recipient: 'bilal@apex.test', resource: { type: 'objective', id: 'o1' }, right: 'read' },
    ]);
  });

  it('écrit à une adresse sans compte confirmé, pas aux autres, et répond pareil dans les deux cas', async () => {
    const succeeded = recordEvents<ObjectiveInvitationSucceededEvent>(
      t.app,
      'objective-invitation.succeeded',
    );
    t.signIn('bilal@apex.test');

    const known = await invite(alice);
    const unknown = await invite(alice, { email: 'chloe@apex.test', right: 'read' });

    for (const response of [known, unknown]) {
      expect(response.status).toBe(202);
      expect(response.body).toEqual({ requestId: expect.any(String) });
    }
    await vi.waitFor(() => expect(succeeded).toHaveLength(2));
    expect(Object.keys(succeeded[0].payload)).toEqual(Object.keys(succeeded[1].payload));
    expect(t.emails.sent.map(({ to }) => to)).toEqual(['chloe@apex.test']);
  });

  it("annonce FAIL_TO_SEND_INVITATION quand l'e-mail ne part pas, sans laisser d'invitation", async () => {
    const failed = recordEvents<ObjectiveInvitationFailedEvent>(t.app, 'objective-invitation.failed');
    vi.spyOn(t.emails, 'send').mockRejectedValueOnce(new Error('service injoignable'));

    const response = await invite(alice, { email: 'chloe@apex.test', right: 'read' });

    expect(response.status).toBe(202);
    await vi.waitFor(() => expect(failed).toHaveLength(1));
    expect(failed[0].payload).toMatchObject({
      requestId: response.body.requestId,
      code: 'FAIL_TO_SEND_INVITATION',
    });
    expect(t.invitations.invitations).toEqual([]);
  });

  it("répond sans attendre l'invitation", async () => {
    vi.spyOn(t.objectives.isMainObjectiveQuery, 'execute').mockReturnValue(new Promise(() => undefined));

    expect((await invite(alice)).status).toBe(202);
    expect(t.invitations.invitations).toEqual([]);
  });

  it("répond 202 même quand l'invitation sera refusée : seul l'événement le dit", async () => {
    const failed = recordEvents<ObjectiveInvitationFailedEvent>(t.app, 'objective-invitation.failed');

    const response = await invite(alice, { email: 'Alice@Apex.test', right: 'read' });

    expect(response.status).toBe(202);
    await vi.waitFor(() => expect(failed).toHaveLength(1));
    expect(failed[0].payload).toMatchObject({
      requestId: response.body.requestId,
      code: 'CANNOT_INVITE_YOURSELF',
    });
    expect(t.invitations.invitations).toEqual([]);
  });

  it.each([
    ['une adresse mal formée', { email: 'bilal', right: 'read' }],
    ["un droit qui n'existe pas encore", { email: 'bilal@apex.test', right: 'write' }],
    ['un droit absent', { email: 'bilal@apex.test' }],
  ])('refuse %s (400 VALIDATION_ERROR)', async (_, body) => {
    const response = await invite(alice, body);

    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe('VALIDATION_ERROR');
  });

  it('est réservé aux comptes premium et admin (403 FORBIDDEN)', async () => {
    const standard = t.signIn('standard@apex.test');
    grantInvite(standard.id);

    const response = await invite(standard);

    expect(response.status).toBe(403);
    expect(response.body.error.code).toBe('FORBIDDEN');
  });

  it('répond 404 OBJECTIVE_NOT_FOUND à qui ne peut pas inviter sur cet objectif', async () => {
    const response = await invite(t.signIn('bilal@apex.test', ['premium']));

    expect(response.status).toBe(404);
    expect(response.body.error.code).toBe('OBJECTIVE_NOT_FOUND');
    expect(t.invitations.invitations).toEqual([]);
  });
});

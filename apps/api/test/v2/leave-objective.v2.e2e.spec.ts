import type {
  ObjectiveCollaborationLeaveFailedEvent,
  ObjectiveCollaborationLeaveSucceededEvent,
} from '@org/objective-collaboration';
import { collaborationRequestResponseSchema } from '../../src/objective-collaboration/objective-collaboration.schemas';
import { recordEvents } from '../support/published-events';
import type { TestApp } from '../support/test-app';
import { createTestApp } from '../support/test-app';

/**
 * La route, sur l'autorisation en mémoire. Qui peut demander à quitter, et ce que la personne partie ne peut plus
 * faire, se testent contre un vrai OpenFGA dans `test/integration/objective-collaboration…`.
 */
describe('v2 — quitter un objectif (e2e)', () => {
  const o1 = { type: 'objective', id: 'o1' };
  let t: TestApp;
  let alice: ReturnType<TestApp['signIn']>;
  let bilal: ReturnType<TestApp['signIn']>;
  let carole: ReturnType<TestApp['signIn']>;

  beforeEach(async () => {
    t = await createTestApp();
    alice = t.signIn('alice@apex.test');
    bilal = t.signIn('bilal@apex.test');
    carole = t.signIn('carole@apex.test');
    t.authorization.grant({ userId: alice.id, relation: 'owner', resource: o1 });
    for (const { id: userId } of [bilal, carole]) {
      t.authorization.grant({ userId, relation: 'reader', resource: o1 });
    }
    for (const { id: userId } of [alice, bilal, carole]) {
      t.authorization.grant({ userId, relation: 'can_request_leave', resource: o1 });
    }
  });

  afterEach(() => t.close());

  const leave = (who: { authorization: string }) =>
    t.http().post('/v2/objectives/o1/leave').set('Authorization', who.authorization);
  const readers = () => t.authorization.listUsers({ relation: 'reader', resource: o1 });

  it("prend la demande d'un compte standard, puis annonce son départ, et le sien seul (leaveObjective)", async () => {
    const succeeded = recordEvents<ObjectiveCollaborationLeaveSucceededEvent>(
      t.app,
      'objective-collaboration.leave.succeeded',
    );

    const response = await leave(bilal);

    expect(response.status).toBe(202);
    const { requestId } = collaborationRequestResponseSchema.strict().parse(response.body);
    await vi.waitFor(() => expect(succeeded).toHaveLength(1));
    expect(succeeded[0].payload).toEqual({ requestId, userId: bilal.id, objectiveId: 'o1' });
    expect(await readers()).toEqual([carole.id]);
  });

  it("répond aussi 202 au propriétaire : seul l'événement dit OWNER_CANNOT_LEAVE", async () => {
    const failed = recordEvents<ObjectiveCollaborationLeaveFailedEvent>(
      t.app,
      'objective-collaboration.leave.failed',
    );

    const response = await leave(alice);

    expect(response.status).toBe(202);
    await vi.waitFor(() => expect(failed).toHaveLength(1));
    expect(failed[0].payload).toMatchObject({
      requestId: response.body.requestId,
      userId: alice.id,
      code: 'OWNER_CANNOT_LEAVE',
    });
    expect(await t.authorization.listUsers({ relation: 'owner', resource: o1 })).toEqual([alice.id]);
    expect(await readers()).toEqual([bilal.id, carole.id]);
  });

  it("répond 404 OBJECTIVE_NOT_FOUND à une personne étrangère à l'objectif", async () => {
    const david = t.signIn('david@apex.test', ['premium']);

    const response = await leave(david);

    expect(response.status).toBe(404);
    expect(response.body.error.code).toBe('OBJECTIVE_NOT_FOUND');
  });

  it('demande une connexion (401 UNAUTHENTICATED)', async () => {
    const response = await t.http().post('/v2/objectives/o1/leave');

    expect(response.status).toBe(401);
    expect(response.body.error.code).toBe('UNAUTHENTICATED');
  });
});

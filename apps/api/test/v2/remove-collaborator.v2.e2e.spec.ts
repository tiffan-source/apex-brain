import type {
  ObjectiveCollaborationRemoveFailedEvent,
  ObjectiveCollaborationRemoveSucceededEvent,
} from '@org/objective-collaboration';
import { collaborationRequestResponseSchema } from '../../src/objective-collaboration/objective-collaboration.schemas';
import { recordEvents } from '../support/published-events';
import type { TestApp } from '../support/test-app';
import { createTestApp } from '../support/test-app';

/**
 * La route, sur l'autorisation en mémoire. Qui peut retirer, et ce que la personne retirée ne peut plus faire, se
 * testent contre un vrai OpenFGA dans `test/integration/objective-collaboration…`.
 */
describe('v2 — retirer un collaborateur (e2e)', () => {
  const o1 = { type: 'objective', id: 'o1' };
  let t: TestApp;
  let alice: ReturnType<TestApp['signIn']>;
  let bilal: ReturnType<TestApp['signIn']>;

  beforeEach(async () => {
    t = await createTestApp();
    alice = t.signIn('alice@apex.test');
    bilal = t.signIn('bilal@apex.test');
    t.authorization.grant({ userId: alice.id, relation: 'can_remove_collaborator', resource: o1 });
    t.authorization.grant({ userId: bilal.id, relation: 'reader', resource: o1 });
  });

  afterEach(() => t.close());

  const remove = (who: { authorization: string }, collaboratorId: string) =>
    t
      .http()
      .delete(`/v2/objectives/o1/collaborators/${collaboratorId}`)
      .set('Authorization', who.authorization);
  const readers = () => t.authorization.listUsers({ relation: 'reader', resource: o1 });

  it("prend la demande d'un compte standard, puis annonce le retrait (removeCollaborator)", async () => {
    const succeeded = recordEvents<ObjectiveCollaborationRemoveSucceededEvent>(
      t.app,
      'objective-collaboration.remove.succeeded',
    );

    const response = await remove(alice, bilal.id);

    expect(response.status).toBe(202);
    const { requestId } = collaborationRequestResponseSchema.strict().parse(response.body);
    await vi.waitFor(() => expect(succeeded).toHaveLength(1));
    expect(succeeded[0].payload).toEqual({
      requestId,
      userId: alice.id,
      objectiveId: 'o1',
      collaboratorId: bilal.id,
    });
    expect(await readers()).toEqual([]);
  });

  it("répond aussi 202 pour qui ne collabore pas : seul l'événement dit COLLABORATOR_NOT_FOUND", async () => {
    const failed = recordEvents<ObjectiveCollaborationRemoveFailedEvent>(
      t.app,
      'objective-collaboration.remove.failed',
    );

    const response = await remove(alice, 'inconnu');

    expect(response.status).toBe(202);
    await vi.waitFor(() => expect(failed).toHaveLength(1));
    expect(failed[0].payload).toMatchObject({
      requestId: response.body.requestId,
      collaboratorId: 'inconnu',
      code: 'COLLABORATOR_NOT_FOUND',
    });
    expect(await readers()).toEqual([bilal.id]);
  });

  it('répond 404 OBJECTIVE_NOT_FOUND à qui ne peut pas retirer, même en ayant le droit d’inviter', async () => {
    const carole = t.signIn('carole@apex.test', ['premium']);
    t.authorization.grant({ userId: carole.id, relation: 'can_invite', resource: o1 });

    const response = await remove(carole, bilal.id);

    expect(response.status).toBe(404);
    expect(response.body.error.code).toBe('OBJECTIVE_NOT_FOUND');
    expect(await readers()).toEqual([bilal.id]);
  });

  it('demande une connexion (401 UNAUTHENTICATED)', async () => {
    const response = await t.http().delete(`/v2/objectives/o1/collaborators/${bilal.id}`);

    expect(response.status).toBe(401);
    expect(response.body.error.code).toBe('UNAUTHENTICATED');
  });
});

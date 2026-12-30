import type {
  ObjectiveCollaborationChangeRightFailedEvent,
  ObjectiveCollaborationChangeRightSucceededEvent,
} from '@org/objective-collaboration';
import { collaborationRequestResponseSchema } from '../../src/objective-collaboration/objective-collaboration.schemas';
import { recordEvents } from '../support/published-events';
import type { TestApp } from '../support/test-app';
import { createTestApp } from '../support/test-app';

/**
 * La route, sur l'autorisation en mémoire. Qui peut changer un droit se teste contre un vrai OpenFGA dans
 * `test/integration/objective-collaboration…`.
 */
describe("v2 — changer le droit d'un collaborateur (e2e)", () => {
  const o1 = { type: 'objective', id: 'o1' };
  let t: TestApp;
  let alice: ReturnType<TestApp['signIn']>;
  let bilal: ReturnType<TestApp['signIn']>;

  beforeEach(async () => {
    t = await createTestApp();
    alice = t.signIn('alice@apex.test');
    bilal = t.signIn('bilal@apex.test');
    t.authorization.grant({ userId: alice.id, relation: 'can_change_collaborator_right', resource: o1 });
    t.authorization.grant({ userId: bilal.id, relation: 'reader', resource: o1 });
  });

  afterEach(() => t.close());

  const change = (who: { authorization: string }, collaboratorId: string, body: object) =>
    t
      .http()
      .patch(`/v2/objectives/o1/collaborators/${collaboratorId}/change-right`)
      .set('Authorization', who.authorization)
      .send(body);
  const holders = (relation: string) => t.authorization.listUsers({ relation, resource: o1 });

  it("prend la demande d'un compte standard, puis annonce le nouveau droit (changeCollaboratorRight)", async () => {
    const succeeded = recordEvents<ObjectiveCollaborationChangeRightSucceededEvent>(
      t.app,
      'objective-collaboration.change-right.succeeded',
    );

    const response = await change(alice, bilal.id, { right: 'write' });

    expect(response.status).toBe(202);
    const { requestId } = collaborationRequestResponseSchema.strict().parse(response.body);
    await vi.waitFor(() => expect(succeeded).toHaveLength(1));
    expect(succeeded[0].payload).toEqual({
      requestId,
      userId: alice.id,
      objectiveId: 'o1',
      collaboratorId: bilal.id,
      right: 'write',
    });
    expect(await holders('writer')).toEqual([bilal.id]);
    expect(await holders('reader')).toEqual([]);
  });

  it("répond aussi 202 pour qui ne collabore pas : seul l'événement dit COLLABORATOR_NOT_FOUND", async () => {
    const failed = recordEvents<ObjectiveCollaborationChangeRightFailedEvent>(
      t.app,
      'objective-collaboration.change-right.failed',
    );

    const response = await change(alice, 'inconnu', { right: 'write' });

    expect(response.status).toBe(202);
    await vi.waitFor(() => expect(failed).toHaveLength(1));
    expect(failed[0].payload).toMatchObject({
      requestId: response.body.requestId,
      collaboratorId: 'inconnu',
      code: 'COLLABORATOR_NOT_FOUND',
    });
    expect(await holders('writer')).toEqual([]);
  });

  it.each([{}, { right: 'owner' }, { right: null }])('refuse %j (400 VALIDATION_ERROR)', async (body) => {
    const response = await change(alice, bilal.id, body);

    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe('VALIDATION_ERROR');
    expect(await holders('reader')).toEqual([bilal.id]);
  });

  it('répond 404 OBJECTIVE_NOT_FOUND à qui ne peut pas changer un droit, même en pouvant retirer', async () => {
    const carole = t.signIn('carole@apex.test', ['premium']);
    t.authorization.grant({ userId: carole.id, relation: 'can_remove_collaborator', resource: o1 });

    const response = await change(carole, bilal.id, { right: 'write' });

    expect(response.status).toBe(404);
    expect(response.body.error.code).toBe('OBJECTIVE_NOT_FOUND');
    expect(await holders('writer')).toEqual([]);
  });

  it('demande une connexion (401 UNAUTHENTICATED)', async () => {
    const response = await t
      .http()
      .patch(`/v2/objectives/o1/collaborators/${bilal.id}/change-right`)
      .send({ right: 'write' });

    expect(response.status).toBe(401);
    expect(response.body.error.code).toBe('UNAUTHENTICATED');
  });
});

import { objectiveParticipantsResponseSchema } from '../../src/objectives/bff/objective-participants.schemas';
import type { TestApp } from '../support/test-app';
import { createTestApp } from '../support/test-app';

/**
 * La route, sur l'autorisation en mémoire. La garde se teste pour toute ressource dans
 * `test/authorization.e2e.spec.ts`, et les règles du modèle contre un vrai OpenFGA dans
 * `test/integration/objective-participants.integration.spec.ts`.
 */
describe("v2 — BFF : participants d'un objectif (e2e)", () => {
  let t: TestApp;

  beforeEach(async () => {
    t = await createTestApp();
  });

  afterEach(() => t.close());

  const objective = { type: 'objective', id: 'o1' };

  const consult = (who: { authorization: string }) =>
    t.http().get('/v2/bff/objectives/o1/participants').set('Authorization', who.authorization);

  it("rend les personnes qui participent à l'objectif, et dit laquelle en est propriétaire (getObjectiveParticipants)", async () => {
    const alice = t.signIn('alice@apex.test');
    const carole = t.signIn('carole@apex.test');
    t.authorization.grant({ userId: alice.id, relation: 'can_view_participants', resource: objective });
    t.authorization.grant({ userId: alice.id, relation: 'participant', resource: objective });
    t.authorization.grant({ userId: alice.id, relation: 'owner', resource: objective });
    t.authorization.grant({ userId: carole.id, relation: 'participant', resource: objective });

    const response = await consult(alice);

    expect(response.status).toBe(200);
    expect(objectiveParticipantsResponseSchema.parse(response.body)).toEqual({
      participants: [
        { id: alice.id, isOwner: true },
        { id: carole.id, isOwner: false },
      ],
    });
  });

  it('répond 404 OBJECTIVE_NOT_FOUND à qui ne peut pas les consulter', async () => {
    const response = await consult(t.signIn('bilal@apex.test'));

    expect(response.status).toBe(404);
    expect(response.body.error.code).toBe('OBJECTIVE_NOT_FOUND');
  });
});

import type {
  ObjectiveInvitationFailedEvent,
  ObjectiveInvitationSucceededEvent,
} from '@org/objective-invitation';
import { OpenFgaAuthorization } from '@org/openfga';
import type { OpenFgaStore } from '../support/openfga-store';
import { createOpenFgaStore, openFgaTestUrl } from '../support/openfga-store';
import { recordEvents } from '../support/published-events';
import type { TestApp } from '../support/test-app';
import { createTestApp } from '../support/test-app';

/** L'API contre un vrai OpenFGA, avec le modèle d'Apex ; les comptes, objectifs et invitations sont en mémoire. */
describe.skipIf(!openFgaTestUrl)('Inviter sur un objectif, contre OpenFGA (intégration)', () => {
  let openFga: OpenFgaStore;
  let t: TestApp;

  beforeEach(async () => {
    openFga = await createOpenFgaStore();
    t = await createTestApp({}, { authorization: new OpenFgaAuthorization(openFga.config) });
  });

  afterEach(async () => {
    await t?.close();
    await openFga?.delete();
  });

  it("Alice invite Bilal en lecture sur son objectif : l'issue arrive par un événement, et Bilal n'y a encore aucun accès", async () => {
    const succeeded = recordEvents<ObjectiveInvitationSucceededEvent>(
      t.app,
      'objective-invitation.succeeded',
    );
    const failed = recordEvents<ObjectiveInvitationFailedEvent>(t.app, 'objective-invitation.failed');
    const alice = t.signIn('alice@apex.test', ['premium']);
    const bilal = t.signIn('bilal@apex.test', ['premium']);
    const post = (path: string, who: typeof alice, body: object) =>
      t.http().post(path).set('Authorization', who.authorization).send(body);

    const { id } = (await post('/v2/objectives', alice, { title: 'Courir un marathon' })).body;
    const invite = (who: typeof alice, email: string, objectiveId = id) =>
      post(`/v2/objectives/${objectiveId}/invitations`, who, { email, right: 'read' });

    // Alice lance une invitation : la demande est prise, puis son résultat est annoncé.
    const accepted = await invite(alice, 'bilal@apex.test');
    expect(accepted.status).toBe(202);
    await vi.waitFor(() => expect(succeeded).toHaveLength(1));
    expect(succeeded[0].payload).toMatchObject({
      requestId: accepted.body.requestId,
      userId: alice.id,
      objectiveId: id,
    });

    // Elle recommence : la demande est prise aussi, et c'est l'événement qui la refuse.
    const again = await invite(alice, 'Bilal@Apex.test');
    expect(again.status).toBe(202);
    await vi.waitFor(() => expect(failed).toHaveLength(1));
    expect(failed[0].payload).toMatchObject({ requestId: again.body.requestId, code: 'ALREADY_INVITED' });
    expect(t.invitations.invitations).toHaveLength(1);

    // Invité n'est pas collaborateur : Bilal ne voit pas les participants, et ne peut pas inviter à son tour.
    const participants = await t
      .http()
      .get(`/v2/bff/objectives/${id}/participants`)
      .set('Authorization', bilal.authorization);
    expect(participants.status).toBe(404);
    expect((await invite(bilal, 'carole@apex.test')).status).toBe(404);

    // Une étape ne se partage pas seule.
    const stage = (await post(`/v2/objectives/${id}/sub-objectives`, alice, { title: 'Préparer' })).body;
    expect((await invite(alice, 'carole@apex.test', stage.id)).status).toBe(404);
  });

  it("Alice ne peut plus inviter sur un objectif qu'elle a supprimé, même si OpenFGA l'en dit encore propriétaire", async () => {
    const failed = recordEvents<ObjectiveInvitationFailedEvent>(t.app, 'objective-invitation.failed');
    const alice = t.signIn('alice@apex.test', ['premium']);
    const as = { Authorization: alice.authorization };
    const { id } = (await t.http().post('/v2/objectives').set(as).send({ title: 'Courir' })).body;
    await t.http().delete(`/v2/objectives/${id}`).set(as);

    await t
      .http()
      .post(`/v2/objectives/${id}/invitations`)
      .set(as)
      .send({ email: 'b@apex.test', right: 'read' });

    await vi.waitFor(() => expect(failed).toHaveLength(1));
    expect(failed[0].payload.code).toBe('OBJECTIVE_NOT_FOUND');
    expect(t.invitations.invitations).toEqual([]);
  });
});

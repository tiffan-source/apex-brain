import type {
  ObjectiveInvitationAcceptFailedEvent,
  ObjectiveInvitationAcceptSucceededEvent,
  ObjectiveInvitationDeclineSucceededEvent,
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

  it("Bilal accepte l'invitation d'Alice : il voit les participants, dont lui, mais n'invite pas", async () => {
    const invited = recordEvents<ObjectiveInvitationSucceededEvent>(t.app, 'objective-invitation.succeeded');
    const accepted = recordEvents<ObjectiveInvitationAcceptSucceededEvent>(
      t.app,
      'objective-invitation.accept.succeeded',
    );
    const refused = recordEvents<ObjectiveInvitationAcceptFailedEvent>(
      t.app,
      'objective-invitation.accept.failed',
    );
    const alice = t.signIn('alice@apex.test', ['premium']);
    const bilal = t.signIn('bilal@apex.test', ['premium']);
    const carole = t.signIn('carole@apex.test');
    const post = (path: string, who: { authorization: string }, body: object = {}) =>
      t.http().post(path).set('Authorization', who.authorization).send(body);
    const participants = (who: { authorization: string }) =>
      t.http().get(`/v2/bff/objectives/${id}/participants`).set('Authorization', who.authorization);

    const { id } = (await post('/v2/objectives', alice, { title: 'Courir un marathon' })).body;
    await post(`/v2/objectives/${id}/invitations`, alice, { email: 'bilal@apex.test', right: 'read' });
    await vi.waitFor(() => expect(invited).toHaveLength(1));
    const { invitationId } = invited[0].payload;

    // Carole connaît l'id de l'invitation, mais elle ne lui est pas adressée.
    await post(`/v2/invitations/${invitationId}/accept`, carole);
    await vi.waitFor(() => expect(refused).toHaveLength(1));
    expect(refused[0].payload.code).toBe('INVITATION_NOT_FOUND');
    expect((await participants(carole)).status).toBe(404);

    // Bilal accepte.
    expect((await post(`/v2/invitations/${invitationId}/accept`, bilal)).status).toBe(202);
    await vi.waitFor(() => expect(accepted).toHaveLength(1));
    expect(accepted[0].payload).toMatchObject({ userId: bilal.id, objectiveId: id });

    // Alice et lui voient les mêmes participants.
    for (const who of [alice, bilal]) {
      const response = await participants(who);
      expect(response.status).toBe(200);
      expect(response.body.participants).toHaveLength(2);
      expect(response.body.participants).toEqual(
        expect.arrayContaining([
          { id: alice.id, isOwner: true },
          { id: bilal.id, isOwner: false },
        ]),
      );
    }

    // Collaborer en lecture ne permet pas d'inviter, même avec un compte premium.
    const invite = await post(`/v2/objectives/${id}/invitations`, bilal, {
      email: 'carole@apex.test',
      right: 'read',
    });
    expect(invite.status).toBe(404);

    // L'invitation n'existe plus : elle ne s'accepte pas deux fois.
    expect(t.invitations.invitations).toEqual([]);
    await post(`/v2/invitations/${invitationId}/accept`, bilal);
    await vi.waitFor(() => expect(refused).toHaveLength(2));
    expect(refused[1].payload.code).toBe('INVITATION_NOT_FOUND');
  });

  it("Bilal refuse l'invitation d'Alice : il n'a aucun accès, et elle peut l'inviter de nouveau", async () => {
    const invited = recordEvents<ObjectiveInvitationSucceededEvent>(t.app, 'objective-invitation.succeeded');
    const declined = recordEvents<ObjectiveInvitationDeclineSucceededEvent>(
      t.app,
      'objective-invitation.decline.succeeded',
    );
    const alice = t.signIn('alice@apex.test', ['premium']);
    const bilal = t.signIn('bilal@apex.test');
    const post = (path: string, who: { authorization: string }, body: object = {}) =>
      t.http().post(path).set('Authorization', who.authorization).send(body);
    const { id } = (await post('/v2/objectives', alice, { title: 'Courir un marathon' })).body;
    const invite = () =>
      post(`/v2/objectives/${id}/invitations`, alice, { email: 'bilal@apex.test', right: 'read' });
    await invite();
    await vi.waitFor(() => expect(invited).toHaveLength(1));

    const { invitationId } = invited[0].payload;
    expect((await post(`/v2/invitations/${invitationId}/decline`, bilal)).status).toBe(202);
    await vi.waitFor(() => expect(declined).toHaveLength(1));

    expect(declined[0].payload).toMatchObject({ userId: bilal.id, invitationId, objectiveId: id });
    expect(t.invitations.invitations).toEqual([]);
    const participants = await t
      .http()
      .get(`/v2/bff/objectives/${id}/participants`)
      .set('Authorization', bilal.authorization);
    expect(participants.status).toBe(404);

    await invite();
    await vi.waitFor(() => expect(invited).toHaveLength(2));
  });

  it("Alice ne peut pas réinviter Bilal sur le tournoi, où il collabore déjà, mais elle l'invite sur le voyage", async () => {
    const invited = recordEvents<ObjectiveInvitationSucceededEvent>(t.app, 'objective-invitation.succeeded');
    const failed = recordEvents<ObjectiveInvitationFailedEvent>(t.app, 'objective-invitation.failed');
    const accepted = recordEvents<ObjectiveInvitationAcceptSucceededEvent>(
      t.app,
      'objective-invitation.accept.succeeded',
    );
    const alice = t.signIn('alice@apex.test', ['premium']);
    const bilal = t.signIn('bilal@apex.test');
    const post = (path: string, who: { authorization: string }, body: object = {}) =>
      t.http().post(path).set('Authorization', who.authorization).send(body);
    const invite = (objectiveId: string, email: string) =>
      post(`/v2/objectives/${objectiveId}/invitations`, alice, { email, right: 'read' });
    const relationsOf = async (objectiveId: string) =>
      (await openFga.relations.read({ object: `objective:${objectiveId}` })).tuples.map(({ key }) => key);

    const { id: tournoi } = (await post('/v2/objectives', alice, { title: 'Organiser un tournoi' })).body;
    const { id: voyage } = (await post('/v2/objectives', alice, { title: 'Préparer un voyage' })).body;
    await invite(tournoi, 'bilal@apex.test');
    await vi.waitFor(() => expect(invited).toHaveLength(1));
    await post(`/v2/invitations/${invited[0].payload.invitationId}/accept`, bilal);
    await vi.waitFor(() => expect(accepted).toHaveLength(1));
    const before = await relationsOf(tournoi);
    expect(before).toHaveLength(2);

    // La même adresse, écrite autrement : la demande est prise, et c'est l'événement qui la refuse.
    const again = await invite(tournoi, '  Bilal@Apex.TEST ');
    expect(again.status).toBe(202);
    await vi.waitFor(() => expect(failed).toHaveLength(1));
    expect(failed[0].payload).toMatchObject({
      requestId: again.body.requestId,
      userId: alice.id,
      objectiveId: tournoi,
      code: 'ALREADY_COLLABORATOR',
    });

    // Ni invitation, ni droit de plus : celui de Bilal n'a pas bougé.
    expect(t.invitations.invitations).toEqual([]);
    expect(await relationsOf(tournoi)).toEqual(before);

    // Collaborer au tournoi ne dit rien du voyage.
    await invite(voyage, 'bilal@apex.test');
    await vi.waitFor(() => expect(invited).toHaveLength(2));
    expect(t.invitations.invitations).toMatchObject([
      { recipient: 'bilal@apex.test', resource: { type: 'objective', id: voyage } },
    ]);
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

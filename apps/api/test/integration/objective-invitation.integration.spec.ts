import type {
  ObjectiveInvitationAcceptFailedEvent,
  ObjectiveInvitationAcceptSucceededEvent,
  ObjectiveInvitationCancelFailedEvent,
  ObjectiveInvitationCancelSucceededEvent,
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

  it("Alice annule l'invitation de Bilal : l'ancien id ne sert plus à rien, et une nouvelle invitation réussit", async () => {
    const invited = recordEvents<ObjectiveInvitationSucceededEvent>(t.app, 'objective-invitation.succeeded');
    const cancelled = recordEvents<ObjectiveInvitationCancelSucceededEvent>(
      t.app,
      'objective-invitation.cancel.succeeded',
    );
    const notCancelled = recordEvents<ObjectiveInvitationCancelFailedEvent>(
      t.app,
      'objective-invitation.cancel.failed',
    );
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
    const post = (path: string, who: { authorization: string }, body: object = {}) =>
      t.http().post(path).set('Authorization', who.authorization).send(body);
    const { id: tournoi } = (await post('/v2/objectives', alice, { title: 'Organiser un tournoi' })).body;
    const { id: voyage } = (await post('/v2/objectives', alice, { title: 'Préparer un voyage' })).body;
    const invite = () =>
      post(`/v2/objectives/${tournoi}/invitations`, alice, { email: 'bilal@apex.test', right: 'read' });
    const cancel = (who: { authorization: string }, objectiveId: string, invitationId: string) =>
      t
        .http()
        .delete(`/v2/objectives/${objectiveId}/invitations/${invitationId}`)
        .set('Authorization', who.authorization);
    await invite();
    await vi.waitFor(() => expect(invited).toHaveLength(1));
    const { invitationId } = invited[0].payload;

    // Par le mauvais objectif, même le sien, l'invitation reste intacte.
    const elsewhere = await cancel(alice, voyage, invitationId);
    expect(elsewhere.status).toBe(202);
    await vi.waitFor(() => expect(notCancelled).toHaveLength(1));
    expect(notCancelled[0].payload).toMatchObject({
      requestId: elsewhere.body.requestId,
      code: 'INVITATION_NOT_FOUND',
    });
    expect(t.invitations.invitations).toMatchObject([{ id: invitationId }]);

    // Annuler est au propriétaire : l'invité, lui, refuse.
    expect((await cancel(bilal, tournoi, invitationId)).status).toBe(404);
    expect(t.invitations.invitations).toHaveLength(1);

    const response = await cancel(alice, tournoi, invitationId);
    expect(response.status).toBe(202);
    await vi.waitFor(() => expect(cancelled).toHaveLength(1));
    expect(cancelled[0].payload).toEqual({
      requestId: response.body.requestId,
      userId: alice.id,
      invitationId,
      objectiveId: tournoi,
    });
    expect(t.invitations.invitations).toEqual([]);

    // Bilal a gardé l'ancien id : il n'obtient rien.
    await post(`/v2/invitations/${invitationId}/accept`, bilal);
    await vi.waitFor(() => expect(refused).toHaveLength(1));
    expect(refused[0].payload.code).toBe('INVITATION_NOT_FOUND');
    const relations = await openFga.relations.read({ object: `objective:${tournoi}` });
    expect(relations.tuples).toHaveLength(1);

    // La nouvelle invitation a un autre id, et s'accepte.
    await invite();
    await vi.waitFor(() => expect(invited).toHaveLength(2));
    const { invitationId: newId } = invited[1].payload;
    expect(newId).not.toBe(invitationId);
    await post(`/v2/invitations/${newId}/accept`, bilal);
    await vi.waitFor(() => expect(accepted).toHaveLength(1));
  });

  it('quand Alice annule pendant que Bilal accepte, une seule décision prend effet', async () => {
    const invited = recordEvents<ObjectiveInvitationSucceededEvent>(t.app, 'objective-invitation.succeeded');
    const cancelled = recordEvents(t.app, 'objective-invitation.cancel.succeeded');
    const notCancelled = recordEvents(t.app, 'objective-invitation.cancel.failed');
    const accepted = recordEvents(t.app, 'objective-invitation.accept.succeeded');
    const refused = recordEvents(t.app, 'objective-invitation.accept.failed');
    const alice = t.signIn('alice@apex.test', ['premium']);
    const bilal = t.signIn('bilal@apex.test');
    const as = ({ authorization }: { authorization: string }) => ({ Authorization: authorization });

    for (let round = 1; round <= 5; round++) {
      const { id } = (await t.http().post('/v2/objectives').set(as(alice)).send({ title: 'Courir' })).body;
      const invitationsPath = `/v2/objectives/${id}/invitations`;
      await t.http().post(invitationsPath).set(as(alice)).send({ email: 'bilal@apex.test', right: 'read' });
      await vi.waitFor(() => expect(invited).toHaveLength(round));
      const { invitationId } = invited[round - 1].payload;
      const acceptedBefore = accepted.length;

      await Promise.all([
        t.http().delete(`${invitationsPath}/${invitationId}`).set(as(alice)),
        t.http().post(`/v2/invitations/${invitationId}/accept`).set(as(bilal)),
      ]);

      await vi.waitFor(() => {
        expect(cancelled.length + accepted.length).toBe(round);
        expect(notCancelled.length + refused.length).toBe(round);
      });
      // Celle qui a réussi est celle qui se voit : Bilal ne participe que s'il a accepté.
      const participants = await t.http().get(`/v2/bff/objectives/${id}/participants`).set(as(bilal));
      expect(participants.status).toBe(accepted.length > acceptedBefore ? 200 : 404);
      expect(t.invitations.invitations).toEqual([]);
    }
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

  it('Bilal quitte le tournoi, perd aussitôt son accès et peut accepter une nouvelle invitation', async () => {
    const invited = recordEvents<ObjectiveInvitationSucceededEvent>(t.app, 'objective-invitation.succeeded');
    const accepted = recordEvents<ObjectiveInvitationAcceptSucceededEvent>(
      t.app,
      'objective-invitation.accept.succeeded',
    );
    const alice = t.signIn('alice@apex.test', ['premium']);
    const bilal = t.signIn('bilal@apex.test');
    const carole = t.signIn('carole@apex.test');
    const david = t.signIn('david@apex.test');
    const as = ({ authorization }: typeof alice) => ({ Authorization: authorization });
    const create = async (title: string) =>
      (await t.http().post('/v2/objectives').set(as(alice)).send({ title }).expect(201)).body.id;
    const tournoi = await create('Organiser un tournoi');
    const voyage = await create('Préparer un voyage');
    const participants = (who: typeof alice, id = tournoi) =>
      t.http().get(`/v2/bff/objectives/${id}/participants`).set(as(who));
    const leave = (who: typeof alice) => t.http().post(`/v2/objectives/${tournoi}/leave`).set(as(who));
    const share = async (id: string, email: string, who: typeof alice) => {
      const index = invited.length;
      await t
        .http()
        .post(`/v2/objectives/${id}/invitations`)
        .set(as(alice))
        .send({ email, right: 'read' })
        .expect(202);
      await vi.waitFor(() => expect(invited).toHaveLength(index + 1));
      const { invitationId } = invited[index].payload;
      await t.http().post(`/v2/invitations/${invitationId}/accept`).set(as(who)).expect(202);
      await vi.waitFor(() =>
        expect(accepted[index]?.payload).toMatchObject({ invitationId, userId: who.id }),
      );
      return invitationId;
    };

    const first = await share(tournoi, 'bilal@apex.test', bilal);
    await share(tournoi, 'carole@apex.test', carole);
    await share(voyage, 'bilal@apex.test', bilal);
    expect((await leave(alice).expect(409)).body.error.code).toBe('OWNER_CANNOT_LEAVE');
    expect((await participants(bilal).expect(200)).body.participants).toHaveLength(3);

    await leave(bilal).expect(204);
    const refused = await participants(bilal).expect(404);
    expect(refused.body.error.code).toBe('OBJECTIVE_NOT_FOUND');
    expect(refused.body).toEqual((await participants(david).expect(404)).body);
    expect((await leave(bilal).expect(404)).body).toEqual((await leave(david).expect(404)).body);

    const remaining = (await participants(carole).expect(200)).body.participants;
    expect(remaining).toHaveLength(2);
    expect(remaining).toContainEqual({ id: alice.id, isOwner: true });
    expect(remaining).toContainEqual({ id: carole.id, isOwner: false });
    await participants(bilal, voyage).expect(200);

    // L'invitation déjà consommée ne permet pas à Bilal de revenir.
    const rejected = recordEvents<ObjectiveInvitationAcceptFailedEvent>(
      t.app,
      'objective-invitation.accept.failed',
    );
    await t.http().post(`/v2/invitations/${first}/accept`).set(as(bilal)).expect(202);
    await vi.waitFor(() => expect(rejected[0]?.payload.code).toBe('INVITATION_NOT_FOUND'));
    await participants(bilal).expect(404);

    expect(await share(tournoi, 'bilal@apex.test', bilal)).not.toBe(first);
    await participants(bilal).expect(200);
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

import type {
  ObjectiveInvitationAcceptSucceededEvent,
  ObjectiveInvitationSucceededEvent,
} from '@org/objective-invitation';
import { OpenFgaAuthorization } from '@org/openfga';
import type { OpenFgaStore } from '../support/openfga-store';
import { createOpenFgaStore, openFgaTestUrl } from '../support/openfga-store';
import { recordEvents } from '../support/published-events';
import type { TestApp } from '../support/test-app';
import { createTestApp } from '../support/test-app';

/** L'API contre un vrai OpenFGA, avec le modèle d'Apex ; les comptes, objectifs et invitations sont en mémoire. */
describe.skipIf(!openFgaTestUrl)('Quitter un objectif, contre OpenFGA (intégration)', () => {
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

  it("Bilal quitte le tournoi : il y redevient un étranger, les autres gardent leur place, et Alice peut l'inviter de nouveau", async () => {
    const invited = recordEvents<ObjectiveInvitationSucceededEvent>(t.app, 'objective-invitation.succeeded');
    const accepted = recordEvents<ObjectiveInvitationAcceptSucceededEvent>(
      t.app,
      'objective-invitation.accept.succeeded',
    );
    const alice = t.signIn('alice@apex.test', ['premium']);
    const bilal = t.signIn('bilal@apex.test');
    const carole = t.signIn('carole@apex.test');
    const david = t.signIn('david@apex.test');
    type Person = typeof alice;
    const post = (path: string, who: Person, body: object = {}) =>
      t.http().post(path).set('Authorization', who.authorization).send(body);
    const leave = (who: Person, objectiveId: string) => post(`/v2/objectives/${objectiveId}/leave`, who);
    const participants = (who: Person, objectiveId: string) =>
      t.http().get(`/v2/bff/objectives/${objectiveId}/participants`).set('Authorization', who.authorization);
    /** Les relations qu'OpenFGA garde sur un objectif. */
    const relationsOf = async (objectiveId: string) =>
      (await openFga.relations.read({ object: `objective:${objectiveId}` })).tuples
        .map(({ key }) => `${key.user} ${key.relation}`)
        .sort();
    /** Alice invite la personne, qui accepte ; rend l'id de l'invitation. */
    const share = async (objectiveId: string, email: string, who: Person) => {
      const invitedBefore = invited.length;
      const acceptedBefore = accepted.length;
      await post(`/v2/objectives/${objectiveId}/invitations`, alice, { email, right: 'read' });
      await vi.waitFor(() => expect(invited).toHaveLength(invitedBefore + 1));
      const { invitationId } = invited[invitedBefore].payload;
      await post(`/v2/invitations/${invitationId}/accept`, who);
      await vi.waitFor(() => expect(accepted).toHaveLength(acceptedBefore + 1));
      return invitationId;
    };

    const { id: tournoi } = (await post('/v2/objectives', alice, { title: 'Organiser un tournoi' })).body;
    const { id: voyage } = (await post('/v2/objectives', alice, { title: 'Préparer un voyage' })).body;
    const firstInvitationId = await share(tournoi, 'bilal@apex.test', bilal);
    await share(tournoi, 'carole@apex.test', carole);
    await share(voyage, 'bilal@apex.test', bilal);

    // Alice ne quitte pas l'objectif dont elle est propriétaire, et rien n'y change.
    const refused = await leave(alice, tournoi);
    expect(refused.status).toBe(409);
    expect(refused.body.error.code).toBe('OWNER_CANNOT_LEAVE');
    expect((await participants(alice, tournoi)).body.participants).toHaveLength(3);

    // Une étape ne se quitte pas : seul l'objectif principal a des participants.
    const stage = (await post(`/v2/objectives/${tournoi}/sub-objectives`, alice, { title: 'Réserver' })).body;
    expect((await leave(bilal, stage.id)).status).toBe(404);

    // Bilal met fin lui-même à son accès au tournoi, sans rôle particulier.
    expect((await leave(bilal, tournoi)).status).toBe(204);

    // Il y reçoit désormais la réponse de David, qui n'a jamais rien eu à voir avec le tournoi.
    for (const ask of [participants, leave]) {
      const ofBilal = await ask(bilal, tournoi);
      const ofDavid = await ask(david, tournoi);
      expect(ofBilal.status).toBe(404);
      expect(ofBilal.body.error.code).toBe('OBJECTIVE_NOT_FOUND');
      expect(ofBilal.body).toEqual(ofDavid.body);
    }

    // Alice et Carole gardent leur place au tournoi, et Bilal la sienne au voyage.
    const remaining = await participants(carole, tournoi);
    expect(remaining.status).toBe(200);
    expect(remaining.body.participants).toHaveLength(2);
    expect(remaining.body.participants).toEqual(
      expect.arrayContaining([
        { id: alice.id, isOwner: true },
        { id: carole.id, isOwner: false },
      ]),
    );
    expect((await participants(bilal, voyage)).status).toBe(200);
    expect(await relationsOf(tournoi)).toEqual([`user:${alice.id} owner`, `user:${carole.id} reader`].sort());
    expect(await relationsOf(voyage)).toEqual([`user:${alice.id} owner`, `user:${bilal.id} reader`].sort());

    // Le scénario de 07b, rejoué après un départ : plus d'ALREADY_COLLABORATOR. Alice réinvite Bilal, sous un nouvel
    // id, et il accepte.
    expect(await share(tournoi, 'bilal@apex.test', bilal)).not.toBe(firstInvitationId);
    expect((await participants(bilal, tournoi)).status).toBe(200);
  });
});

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
describe.skipIf(!openFgaTestUrl)(
  "Retirer un collaborateur d'un objectif, contre OpenFGA (intégration)",
  () => {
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

    it("Alice retire Bilal du tournoi : il redevient un étranger, Carole garde son droit, et Alice peut l'inviter de nouveau", async () => {
      const invited = recordEvents<ObjectiveInvitationSucceededEvent>(
        t.app,
        'objective-invitation.succeeded',
      );
      const accepted = recordEvents<ObjectiveInvitationAcceptSucceededEvent>(
        t.app,
        'objective-invitation.accept.succeeded',
      );
      const alice = t.signIn('alice@apex.test', ['premium']);
      const bilal = t.signIn('bilal@apex.test', ['premium']);
      const carole = t.signIn('carole@apex.test');
      const david = t.signIn('david@apex.test');
      type Person = typeof alice;
      const post = (path: string, who: Person, body: object = {}) =>
        t.http().post(path).set('Authorization', who.authorization).send(body);
      const participants = (who: Person, objectiveId: string) =>
        t
          .http()
          .get(`/v2/bff/objectives/${objectiveId}/participants`)
          .set('Authorization', who.authorization);
      const remove = (who: Person, collaboratorId: string, objectiveId: string) =>
        t
          .http()
          .delete(`/v2/objectives/${objectiveId}/collaborators/${encodeURIComponent(collaboratorId)}`)
          .set('Authorization', who.authorization);
      /** Inviter puis accepter ; rend l'id de l'invitation. */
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

      // Un collaborateur ne retire personne, lui-même compris : c'est au propriétaire.
      for (const target of [carole, bilal]) {
        const refused = await remove(bilal, target.id, tournoi);
        expect(refused.status).toBe(404);
        expect(refused.body.error.code).toBe('OBJECTIVE_NOT_FOUND');
      }
      expect((await participants(bilal, tournoi)).body.participants).toHaveLength(3);

      expect((await remove(alice, bilal.id, tournoi)).status).toBe(204);

      // Sa commande suivante échoue comme celle de David, qui n'a jamais rien eu à voir avec le tournoi.
      const ofBilal = await participants(bilal, tournoi);
      const ofDavid = await participants(david, tournoi);
      expect(ofBilal.status).toBe(404);
      expect(ofBilal.body).toEqual(ofDavid.body);

      // Carole garde son droit, et Bilal le sien sur le voyage.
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

      // Absents : déjà retiré, la propriétaire elle-même, jamais venu, ou un id qu'OpenFGA ne sait pas lire.
      for (const absent of [bilal.id, alice.id, david.id, `${carole.id}#x`, '*']) {
        const response = await remove(alice, absent, tournoi);
        expect(response.status).toBe(404);
        expect(response.body.error.code).toBe('COLLABORATOR_NOT_FOUND');
      }
      expect((await participants(alice, tournoi)).body.participants).toHaveLength(2);

      // Plus d'ALREADY_COLLABORATOR : la même invitation réussit, sous un nouvel id.
      expect(await share(tournoi, 'bilal@apex.test', bilal)).not.toBe(firstInvitationId);
      expect((await participants(bilal, tournoi)).status).toBe(200);
    });
  },
);

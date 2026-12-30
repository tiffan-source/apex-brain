import type {
  ObjectiveCollaborationRemoveFailedEvent,
  ObjectiveCollaborationRemoveSucceededEvent,
} from '@org/objective-collaboration';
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
describe.skipIf(!openFgaTestUrl)('Collaborer à un objectif, contre OpenFGA (intégration)', () => {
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

  it('Alice retire Bilal du tournoi : il y devient un étranger, Carole garde son droit, et lui garde le sien ailleurs', async () => {
    const invited = recordEvents<ObjectiveInvitationSucceededEvent>(t.app, 'objective-invitation.succeeded');
    const accepted = recordEvents<ObjectiveInvitationAcceptSucceededEvent>(
      t.app,
      'objective-invitation.accept.succeeded',
    );
    const removed = recordEvents<ObjectiveCollaborationRemoveSucceededEvent>(
      t.app,
      'objective-collaboration.remove.succeeded',
    );
    const failed = recordEvents<ObjectiveCollaborationRemoveFailedEvent>(
      t.app,
      'objective-collaboration.remove.failed',
    );
    const alice = t.signIn('alice@apex.test', ['premium']);
    const bilal = t.signIn('bilal@apex.test', ['premium']);
    const carole = t.signIn('carole@apex.test');
    const david = t.signIn('david@apex.test', ['premium']);
    type Person = typeof alice;
    const as = ({ authorization }: Person) => ({ Authorization: authorization });

    const create = async (title: string) =>
      (await t.http().post('/v2/objectives').set(as(alice)).send({ title })).body.id as string;
    const participants = (who: Person, id = tournoi) =>
      t.http().get(`/v2/bff/objectives/${id}/participants`).set(as(who));
    const invite = (who: Person, email: string, id = tournoi) =>
      t.http().post(`/v2/objectives/${id}/invitations`).set(as(who)).send({ email, right: 'read' });
    const rename = (who: Person) =>
      t.http().patch(`/v2/objectives/${tournoi}/rename`).set(as(who)).send({ title: 'À moi' });
    const remove = (who: Person, collaboratorId: string) =>
      t.http().delete(`/v2/objectives/${tournoi}/collaborators/${collaboratorId}`).set(as(who));
    /** Alice invite cette personne, qui accepte. */
    const share = async (who: Person, email: string, id = tournoi) => {
      const already = invited.length;
      expect((await invite(alice, email, id)).status).toBe(202);
      await vi.waitFor(() => expect(invited).toHaveLength(already + 1));
      const { invitationId } = invited[already].payload;
      await t.http().post(`/v2/invitations/${invitationId}/accept`).set(as(who));
      await vi.waitFor(() =>
        expect(accepted.map(({ payload }) => payload.invitationId)).toContain(invitationId),
      );
    };

    const tournoi = await create('Organiser un tournoi');
    const voyage = await create('Préparer un voyage');
    await share(bilal, 'bilal@apex.test');
    await share(carole, 'carole@apex.test');
    await share(bilal, 'bilal@apex.test', voyage);
    expect((await participants(bilal)).status).toBe(200);

    // Retirer quelqu'un est réservé à Alice : pour les autres, collaborateurs compris, l'objectif est introuvable.
    for (const who of [carole, david]) {
      const refused = await remove(who, bilal.id);
      expect(refused.status).toBe(404);
      expect(refused.body.error.code).toBe('OBJECTIVE_NOT_FOUND');
    }
    expect((await participants(bilal)).status).toBe(200);

    // Alice retire Bilal : la demande est prise, puis son résultat est annoncé.
    const response = await remove(alice, bilal.id);
    expect(response.status).toBe(202);
    await vi.waitFor(() => expect(removed).toHaveLength(1));
    expect(removed[0].payload).toEqual({
      requestId: response.body.requestId,
      userId: alice.id,
      objectiveId: tournoi,
      collaboratorId: bilal.id,
    });

    // Quoi qu'il tente sur le tournoi, Bilal reçoit exactement la réponse de David, qui n'y a jamais eu accès.
    for (const attempt of [
      (who: Person) => participants(who),
      (who: Person) => invite(who, 'emma@apex.test'),
      (who: Person) => rename(who),
      (who: Person) => remove(who, carole.id),
    ]) {
      const [formerCollaborator, stranger] = [await attempt(bilal), await attempt(david)];
      expect(formerCollaborator.status).toBe(404);
      expect(formerCollaborator.body).toEqual(stranger.body);
    }

    // Carole et Alice gardent leur place, et Bilal la sienne dans le voyage.
    for (const who of [alice, carole]) {
      const seen = await participants(who);
      expect(seen.status).toBe(200);
      expect(seen.body.participants).toHaveLength(2);
      expect(seen.body.participants).toEqual(
        expect.arrayContaining([
          { id: alice.id, isOwner: true },
          { id: carole.id, isOwner: false },
        ]),
      );
    }
    expect((await participants(bilal, voyage)).status).toBe(200);

    // Qui ne collabore pas ne se retire pas : Bilal une seconde fois, David, Alice elle-même, un id illisible.
    for (const [index, absent] of [bilal.id, david.id, alice.id, 'a%23b'].entries()) {
      const again = await remove(alice, absent);
      expect(again.status).toBe(202);
      await vi.waitFor(() => expect(failed).toHaveLength(index + 1));
      expect(failed[index].payload).toMatchObject({
        requestId: again.body.requestId,
        code: 'COLLABORATOR_NOT_FOUND',
      });
    }
    expect((await participants(alice)).body.participants).toHaveLength(2);

    // Rien ne reste du retrait : Alice réinvite Bilal, qui accepte et retrouve son accès.
    await share(bilal, 'bilal@apex.test');
    expect((await participants(bilal)).status).toBe(200);
  });

  it('retirer efface tout droit de collaborateur que le modèle connaît, pas seulement la lecture', async () => {
    const authorization = new OpenFgaAuthorization(openFga.config);
    const resource = { type: 'objective', id: 'tournoi' };
    const removed = recordEvents<ObjectiveCollaborationRemoveSucceededEvent>(
      t.app,
      'objective-collaboration.remove.succeeded',
    );
    const alice = t.signIn('alice@apex.test');
    await authorization.writeRelationship({ userId: alice.id, relation: 'owner', resource });

    // Les relations qu'on enregistre pour une personne, propriété mise à part : un droit ajouté au modèle y sera.
    const rights = await openFga.recordedRelations('objective');
    expect(rights).toEqual(expect.arrayContaining(['owner', 'reader', 'writer']));
    for (const relation of rights.filter((right) => right !== 'owner')) {
      await authorization.writeRelationship({ userId: 'bilal', relation, resource });
    }

    await t
      .http()
      .delete('/v2/objectives/tournoi/collaborators/bilal')
      .set('Authorization', alice.authorization)
      .expect(202);

    await vi.waitFor(() => expect(removed).toHaveLength(1));
    await expect(authorization.listUsers({ relation: 'participant', resource })).resolves.toEqual([alice.id]);
  });
});

import type {
  ObjectiveCollaborationChangeRightFailedEvent,
  ObjectiveCollaborationChangeRightSucceededEvent,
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

  // Cocher un pas prouvera l'effet du droit d'écriture dès que cette commande passera par la garde (étape 21).
  it("Alice fait passer Bilal de la lecture à l'écriture, le ramène à la lecture, puis le retire", async () => {
    const authorization = new OpenFgaAuthorization(openFga.config);
    const changed = recordEvents<ObjectiveCollaborationChangeRightSucceededEvent>(
      t.app,
      'objective-collaboration.change-right.succeeded',
    );
    const failed = recordEvents<ObjectiveCollaborationChangeRightFailedEvent>(
      t.app,
      'objective-collaboration.change-right.failed',
    );
    const removed = recordEvents<ObjectiveCollaborationRemoveSucceededEvent>(
      t.app,
      'objective-collaboration.remove.succeeded',
    );
    // Un compte standard : perdre son rôle premium n'empêche pas de changer un droit.
    const alice = t.signIn('alice@apex.test');
    const bilal = t.signIn('bilal@apex.test', ['premium']);
    const carole = t.signIn('carole@apex.test');
    const david = t.signIn('david@apex.test');
    type Person = typeof alice;
    const as = ({ authorization: bearer }: Person) => ({ Authorization: bearer });
    const { id: tournoi } = (
      await t.http().post('/v2/objectives').set(as(alice)).send({ title: 'Organiser un tournoi' })
    ).body;
    const resource = { type: 'objective', id: tournoi };
    for (const { id: userId } of [bilal, carole]) {
      await authorization.writeRelationship({ userId, relation: 'reader', resource });
    }
    const change = (who: Person, collaboratorId: string, right: string) =>
      t
        .http()
        .patch(`/v2/objectives/${tournoi}/collaborators/${collaboratorId}/change-right`)
        .set(as(who))
        .send({ right });
    const rights = async () => ({
      readers: (await authorization.listUsers({ relation: 'reader', resource })).sort(),
      writers: (await authorization.listUsers({ relation: 'writer', resource })).sort(),
    });
    /** La question que posera une commande d'écriture. */
    const bilalCanWrite = () => authorization.check({ userId: bilal.id, relation: 'can_write', resource });
    const participants = (who: Person) =>
      t.http().get(`/v2/bff/objectives/${tournoi}/participants`).set(as(who));
    const both = [bilal.id, carole.id].sort();

    // Lui donner l'écriture ne demande pas de nouvelle invitation, et la redonner ne change rien.
    for (const count of [1, 2]) {
      const response = await change(alice, bilal.id, 'write');
      expect(response.status).toBe(202);
      await vi.waitFor(() => expect(changed).toHaveLength(count));
      expect(changed[count - 1].payload).toMatchObject({
        requestId: response.body.requestId,
        right: 'write',
      });
      expect(await rights()).toEqual({ readers: [carole.id], writers: [bilal.id] });
      expect(await bilalCanWrite()).toBe(true);
    }
    expect((await participants(bilal)).body.participants).toHaveLength(3);

    // Changer un droit est réservé à Alice : Bilal n'y touche pas, même en écriture, ni au sien.
    for (const who of [bilal, carole, david]) {
      const refused = await change(who, carole.id, 'write');
      expect(refused.status).toBe(404);
      expect(refused.body.error.code).toBe('OBJECTIVE_NOT_FOUND');
    }

    // La lecture, deux fois aussi.
    for (const count of [3, 4]) {
      await change(alice, bilal.id, 'read');
      await vi.waitFor(() => expect(changed).toHaveLength(count));
      expect(await rights()).toEqual({ readers: both, writers: [] });
      expect(await bilalCanWrite()).toBe(false);
    }
    expect((await participants(bilal)).status).toBe(200);

    // De nouveau l'écriture, puis le retrait : il ne reste aucun droit à Bilal.
    await change(alice, bilal.id, 'write');
    await vi.waitFor(() => expect(changed).toHaveLength(5));
    await t.http().delete(`/v2/objectives/${tournoi}/collaborators/${bilal.id}`).set(as(alice)).expect(202);
    await vi.waitFor(() => expect(removed).toHaveLength(1));
    expect((await participants(bilal)).status).toBe(404);
    expect(await bilalCanWrite()).toBe(false);

    // Changer un droit ne crée pas de collaborateur : Bilal retiré, David, Alice elle-même, un id illisible.
    const absents = [bilal.id, david.id, alice.id, 'a%23b'].flatMap((id) => [
      [id, 'read'],
      [id, 'write'],
    ]);
    for (const [index, [absent, right]] of absents.entries()) {
      expect((await change(alice, absent, right)).status).toBe(202);
      await vi.waitFor(() => expect(failed).toHaveLength(index + 1));
      expect(failed[index].payload).toMatchObject({ right, code: 'COLLABORATOR_NOT_FOUND' });
    }
    expect(await rights()).toEqual({ readers: [carole.id], writers: [] });
  });
});

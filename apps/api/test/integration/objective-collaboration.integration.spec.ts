import type {
  ObjectiveCollaborationLeaveFailedEvent,
  ObjectiveCollaborationLeaveSucceededEvent,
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

  /**
   * Alice partage le tournoi avec Bilal et Carole, et le voyage avec Bilal ; David n'a accès à rien. Avec eux, ce que
   * chacun peut tenter.
   */
  const share = async () => {
    const invited = recordEvents<ObjectiveInvitationSucceededEvent>(t.app, 'objective-invitation.succeeded');
    const accepted = recordEvents<ObjectiveInvitationAcceptSucceededEvent>(
      t.app,
      'objective-invitation.accept.succeeded',
    );
    const alice = t.signIn('alice@apex.test', ['premium']);
    const bilal = t.signIn('bilal@apex.test', ['premium']);
    const carole = t.signIn('carole@apex.test');
    const david = t.signIn('david@apex.test', ['premium']);
    type Person = typeof alice;
    const as = ({ authorization }: Person) => ({ Authorization: authorization });

    const create = async (title: string) =>
      (await t.http().post('/v2/objectives').set(as(alice)).send({ title })).body.id as string;
    const tournoi = await create('Organiser un tournoi');
    const voyage = await create('Préparer un voyage');

    const participants = (who: Person, id = tournoi) =>
      t.http().get(`/v2/bff/objectives/${id}/participants`).set(as(who));
    const invite = (who: Person, email: string, id = tournoi) =>
      t.http().post(`/v2/objectives/${id}/invitations`).set(as(who)).send({ email, right: 'read' });
    const rename = (who: Person) =>
      t.http().patch(`/v2/objectives/${tournoi}/rename`).set(as(who)).send({ title: 'À moi' });
    const remove = (who: Person, collaboratorId: string) =>
      t.http().delete(`/v2/objectives/${tournoi}/collaborators/${collaboratorId}`).set(as(who));
    const leave = (who: Person) => t.http().post(`/v2/objectives/${tournoi}/leave`).set(as(who));
    /** Alice invite cette personne, qui accepte. */
    const welcome = async (who: Person, email: string, id = tournoi) => {
      const already = invited.length;
      expect((await invite(alice, email, id)).status).toBe(202);
      await vi.waitFor(() => expect(invited).toHaveLength(already + 1));
      const { invitationId } = invited[already].payload;
      await t.http().post(`/v2/invitations/${invitationId}/accept`).set(as(who));
      await vi.waitFor(() =>
        expect(accepted.map(({ payload }) => payload.invitationId)).toContain(invitationId),
      );
    };

    /**
     * Bilal n'est plus rien pour le tournoi : quoi qu'il y tente, il reçoit exactement la réponse de David, qui n'y a
     * jamais eu accès. Carole et Alice gardent leur place, et lui la sienne dans le voyage.
     */
    const expectOnlyBilalGone = async () => {
      for (const attempt of [
        (who: Person) => participants(who),
        (who: Person) => invite(who, 'emma@apex.test'),
        (who: Person) => rename(who),
        (who: Person) => remove(who, carole.id),
        (who: Person) => leave(who),
      ]) {
        const [formerCollaborator, stranger] = [await attempt(bilal), await attempt(david)];
        expect(formerCollaborator.status).toBe(404);
        expect(formerCollaborator.body).toEqual(stranger.body);
      }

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
    };

    await welcome(bilal, 'bilal@apex.test');
    await welcome(carole, 'carole@apex.test');
    await welcome(bilal, 'bilal@apex.test', voyage);
    expect((await participants(bilal)).status).toBe(200);

    return {
      alice,
      bilal,
      carole,
      david,
      tournoi,
      participants,
      remove,
      leave,
      welcome,
      expectOnlyBilalGone,
    };
  };

  it('Alice retire Bilal du tournoi : il y devient un étranger, Carole garde son droit, et lui garde le sien ailleurs', async () => {
    const { alice, bilal, carole, david, tournoi, participants, remove, welcome, expectOnlyBilalGone } =
      await share();
    const removed = recordEvents<ObjectiveCollaborationRemoveSucceededEvent>(
      t.app,
      'objective-collaboration.remove.succeeded',
    );
    const failed = recordEvents<ObjectiveCollaborationRemoveFailedEvent>(
      t.app,
      'objective-collaboration.remove.failed',
    );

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

    await expectOnlyBilalGone();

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
    await welcome(bilal, 'bilal@apex.test');
    expect((await participants(bilal)).status).toBe(200);
  });

  it('Bilal quitte le tournoi : il y devient un étranger ; Alice, qui le possède, ne peut pas en partir', async () => {
    const { alice, bilal, david, tournoi, participants, leave, welcome, expectOnlyBilalGone } = await share();
    const left = recordEvents<ObjectiveCollaborationLeaveSucceededEvent>(
      t.app,
      'objective-collaboration.leave.succeeded',
    );
    const failed = recordEvents<ObjectiveCollaborationLeaveFailedEvent>(
      t.app,
      'objective-collaboration.leave.failed',
    );

    // David n'a rien à quitter : pour lui, l'objectif est introuvable.
    const stranger = await leave(david);
    expect(stranger.status).toBe(404);
    expect(stranger.body.error.code).toBe('OBJECTIVE_NOT_FOUND');

    // Alice apprend pourquoi elle ne part pas, et rien ne change.
    const refused = await leave(alice);
    expect(refused.status).toBe(202);
    await vi.waitFor(() => expect(failed).toHaveLength(1));
    expect(failed[0].payload).toEqual({
      requestId: refused.body.requestId,
      userId: alice.id,
      objectiveId: tournoi,
      code: 'OWNER_CANNOT_LEAVE',
      message: expect.any(String),
    });
    expect((await participants(alice)).body.participants).toHaveLength(3);

    // Bilal quitte : la demande est prise, puis son résultat est annoncé.
    const response = await leave(bilal);
    expect(response.status).toBe(202);
    await vi.waitFor(() => expect(left).toHaveLength(1));
    expect(left[0].payload).toEqual({
      requestId: response.body.requestId,
      userId: bilal.id,
      objectiveId: tournoi,
    });
    await expectOnlyBilalGone();

    // Rien ne reste du départ : Alice réinvite Bilal, qui accepte et retrouve son accès.
    await welcome(bilal, 'bilal@apex.test');
    expect((await participants(bilal)).status).toBe(200);
  });

  it.each(['retirer', 'quitter'])(
    '%s efface tout droit de collaborateur que le modèle connaît, pas seulement la lecture',
    async (gesture) => {
      const authorization = new OpenFgaAuthorization(openFga.config);
      const resource = { type: 'objective', id: 'tournoi' };
      const alice = t.signIn('alice@apex.test');
      const bilal = t.signIn('bilal@apex.test');
      await authorization.writeRelationship({ userId: alice.id, relation: 'owner', resource });

      // Les relations qu'on enregistre pour une personne, propriété mise à part : un droit ajouté au modèle y sera.
      const rights = await openFga.recordedRelations('objective');
      expect(rights).toEqual(expect.arrayContaining(['owner', 'reader', 'writer']));
      for (const relation of rights.filter((right) => right !== 'owner')) {
        await authorization.writeRelationship({ userId: bilal.id, relation, resource });
      }

      const request =
        gesture === 'retirer'
          ? t
              .http()
              .delete(`/v2/objectives/tournoi/collaborators/${bilal.id}`)
              .set('Authorization', alice.authorization)
          : t.http().post('/v2/objectives/tournoi/leave').set('Authorization', bilal.authorization);
      expect((await request).status).toBe(202);

      await vi.waitFor(async () =>
        expect(await authorization.listUsers({ relation: 'participant', resource })).toEqual([alice.id]),
      );
    },
  );
});

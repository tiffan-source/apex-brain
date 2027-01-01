import type { ObjectiveInvitationSucceededEvent } from '@org/objective-invitation';
import { OpenFgaAuthorization } from '@org/openfga';
import type { OpenFgaStore } from '../support/openfga-store';
import { createOpenFgaStore, openFgaTestUrl } from '../support/openfga-store';
import { recordEvents } from '../support/published-events';
import type { TestApp } from '../support/test-app';
import { createTestApp } from '../support/test-app';

/** L'API contre un vrai OpenFGA, avec le modèle d'Apex ; les comptes, objectifs et invitations sont en mémoire. */
describe.skipIf(!openFgaTestUrl)('Supprimer un objectif partagé, contre OpenFGA (intégration)', () => {
  let openFga: OpenFgaStore;
  let authorization: OpenFgaAuthorization;
  let t: TestApp;

  beforeEach(async () => {
    openFga = await createOpenFgaStore();
    authorization = new OpenFgaAuthorization(openFga.config);
    t = await createTestApp({}, { authorization });
  });

  afterEach(async () => {
    await t?.close();
    await openFga?.delete();
  });

  const relationsOn = async (id: string) =>
    (await openFga.relations.read({ object: `objective:${id}` })).tuples;

  it('Alice supprime le tournoi : plus personne ne le voit, et le voyage reste partagé', async () => {
    const invited = recordEvents<ObjectiveInvitationSucceededEvent>(t.app, 'objective-invitation.succeeded');
    const accepted = recordEvents(t.app, 'objective-invitation.accept.succeeded');
    const alice = t.signIn('alice@apex.test', ['premium']);
    const bilal = t.signIn('bilal@apex.test', ['premium']);
    const as = ({ authorization: token }: typeof alice) => ({ Authorization: token });
    const create = async (title: string) =>
      (await t.http().post('/v2/objectives').set(as(alice)).send({ title })).body.id as string;
    const participants = async (who: typeof alice, id: string) =>
      (await t.http().get(`/v2/bff/objectives/${id}/participants`).set(as(who))).status;
    const remove = async (who: typeof alice, id: string) =>
      (await t.http().delete(`/v2/objectives/${id}`).set(as(who))).status;

    const tournoi = await create('Organiser un tournoi');
    const voyage = await create('Préparer un voyage');
    for (const [index, id] of [tournoi, voyage].entries()) {
      await t
        .http()
        .post(`/v2/objectives/${id}/invitations`)
        .set(as(alice))
        .send({ email: 'bilal@apex.test', right: 'read' });
      await vi.waitFor(() => expect(invited).toHaveLength(index + 1));
      await t.http().post(`/v2/invitations/${invited[index].payload.invitationId}/accept`).set(as(bilal));
      await vi.waitFor(() => expect(accepted).toHaveLength(index + 1));
    }

    // Collaborer ne permet pas de supprimer.
    expect(await remove(bilal, tournoi)).toBe(404);
    expect(await relationsOn(tournoi)).toHaveLength(2);

    expect(await remove(alice, tournoi)).toBe(204);
    await t.cleanUp();
    expect(await relationsOn(tournoi)).toEqual([]);

    // Recommencer ne touche à rien d'autre.
    expect(await remove(alice, tournoi)).toBe(404);
    for (const who of [alice, bilal]) {
      expect(await participants(who, tournoi)).toBe(404);
      expect(await participants(who, voyage)).toBe(200);
    }
    expect(await relationsOn(voyage)).toHaveLength(2);
  });

  it("efface toutes les relations que le modèle connaît, au-delà d'une page, et accepte un id illisible", async () => {
    const [tournoi, voyage] = ['tournoi', 'voyage'].map((id) => ({ type: 'objective', id }));
    for (const relation of await openFga.recordedRelations('objective')) {
      await authorization.writeRelationship({ userId: 'emma', relation, resource: tournoi });
    }
    // OpenFGA n'écrit que 100 relations à la fois.
    for (const batch of [0, 1]) {
      await openFga.relations.writeTuples(
        Array.from({ length: 80 }, (_, index) => ({
          user: `user:u${batch}-${index}`,
          relation: 'reader',
          object: 'objective:tournoi',
        })),
      );
    }
    await authorization.writeRelationship({ userId: 'emma', relation: 'reader', resource: voyage });

    await authorization.deleteRelationshipsOf(tournoi);
    await authorization.deleteRelationshipsOf(tournoi);
    await authorization.deleteRelationshipsOf({ type: 'objective', id: 'a#b' });

    expect(await relationsOn('tournoi')).toEqual([]);
    expect(await relationsOn('voyage')).toHaveLength(1);
  });
});

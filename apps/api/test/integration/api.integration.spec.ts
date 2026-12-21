import type { INestApplication } from '@nestjs/common';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { Test } from '@nestjs/testing';
import { InteractiveAIProvider } from '@org/ai';
import { ScriptedAIProvider } from '@org/ai/testing';
import type { InMemoryEmailSender, InvitationOutcomeEvent } from '@org/collaboration-invitation';
import { EmailSender, InvitationEmailComposer } from '@org/collaboration-invitation';
import type { BusEvent } from '@org/event-bus';
import { SupabaseClientDataAccess } from '@org/supabase';
import request from 'supertest';
import { ProductionAdaptersModule } from '../../src/adapters/production-adapters.module';
import { AppModule } from '../../src/app.module';
import { loadEnvironment } from '../../src/config/environment';
import { configureApp } from '../../src/configure-app';
import type { ObjectiveTreeNodeResponse } from '../../src/objectives/bff/objective-tree.schemas';

const enabled = process.env['SUPABASE_INTEGRATION'] === '1';

/**
 * L'API complète contre un vrai Supabase (`supabase start`) : seuls Gemini (une IA scriptée),
 * Firestore (état des workflows, règles et journal d'usage d'Akari en mémoire) et Resend (une boîte
 * d'envoi en mémoire : aucun e-mail ne part) sont remplacés.
 */
describe.skipIf(!enabled)('API contre Supabase (intégration)', () => {
  let app: INestApplication;
  const ai = new ScriptedAIProvider();
  /** Tout ce que l'application publie, dans l'ordre : l'émetteur de NestJS, écouté à côté de ses handlers. */
  const published: BusEvent[] = [];

  beforeAll(async () => {
    const environment = loadEnvironment({
      ...process.env,
      SUPABASE_URL: process.env['SUPABASE_URL'] ?? process.env['API_URL'],
      SUPABASE_PUBLISHABLE_KEY: process.env['SUPABASE_PUBLISHABLE_KEY'] ?? process.env['ANON_KEY'],
      SUPABASE_SECRET_KEY: process.env['SUPABASE_SECRET_KEY'] ?? process.env['SERVICE_ROLE_KEY'],
      GEMINI_API_KEY: 'non-utilisée',
      WORKFLOW_STATE_STORE: 'memory',
      AKARI_ACCESS_STORE: 'memory',
      INVITATION_MAILER: 'memory',
      THROTTLE_AUTH_LIMIT: '1000',
      THROTTLE_DEFAULT_LIMIT: '10000',
    });

    const moduleRef = await Test.createTestingModule({
      imports: [
        AppModule.register({ environment, adapters: ProductionAdaptersModule.register(environment) }),
      ],
    })
      .overrideProvider(InteractiveAIProvider)
      .useValue(ai)
      .compile();

    app = moduleRef.createNestApplication({ logger: false });
    configureApp(app, environment);
    await app.init();
    app.get(EventEmitter2).onAny((_type, event: BusEvent) => void published.push(event));
  });

  afterAll(() => app?.close());

  const http = () => request(app.getHttpServer());

  /** L'arbre BFF de la personne. */
  const tree = async (who: { authorization: string }): Promise<{ objectives: ObjectiveTreeNodeResponse[] }> =>
    (await http().get('/v2/bff/objective-tree').set('Authorization', who.authorization)).body;

  /** Les titres de l'arbre, en profondeur : l'objectif, ses étapes, puis ses pas. */
  const titles = ({ objectives }: { objectives: ObjectiveTreeNodeResponse[] }): string[] =>
    objectives.flatMap((node) => [
      node.title,
      ...titles({ objectives: node.subObjectives }),
      ...node.tasks.map((task) => task.title),
    ]);

  const register = async (label: string) => {
    const email = `${label}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}@apex.test`;
    const response = await http().post('/v2/auth/register').send({ email, password: 'secret-123456' });
    expect(response.status).toBe(201);
    return {
      id: response.body.user.id as string,
      email,
      refreshToken: response.body.session.refreshToken as string,
      authorization: `Bearer ${response.body.session.accessToken}`,
    };
  };

  const waitForStatus = async (objectiveId: string, authorization: string, status: string) => {
    for (let attempt = 0; attempt < 100; attempt++) {
      const response = await http()
        .get(`/v2/objectives/${objectiveId}/assistant`)
        .set('Authorization', authorization);
      if (response.body.status === status) return response.body;
      await new Promise((resolve) => setTimeout(resolve, 20));
    }
    throw new Error(`statut ${status} jamais atteint`);
  };

  it("couvre chaque cas d'usage, au nom de sa propriétaire seulement", async () => {
    const alice = await register('alice');
    const mallory = await register('mallory');
    const as = (who: { authorization: string }) => ({ Authorization: who.authorization });

    // Rôle : le trigger de la base donne standard dès le premier jeton, ce qui ouvre Akari plus bas.
    expect((await http().get('/v2/auth/me').set(as(alice))).body.roles).toEqual(['standard']);

    // Objectif, étape, pas
    const objective = await http()
      .post('/v2/objectives')
      .set(as(alice))
      .send({ title: 'Courir un marathon', dueDate: '2027-04-01' });
    expect(objective.status).toBe(201);
    const objectiveId = objective.body.id as string;

    const stage = await http()
      .post(`/v2/objectives/${objectiveId}/sub-objectives`)
      .set(as(alice))
      .send({ title: 'Préparer le corps' });
    expect(stage.status).toBe(201);

    const first = await http()
      .post(`/v2/objectives/${stage.body.id}/tasks`)
      .set(as(alice))
      .send({ title: 'Courir 5 km', importance: 4, urgency: 2 });
    const second = await http()
      .post(`/v2/objectives/${stage.body.id}/tasks`)
      .set(as(alice))
      .send({ title: 'Étirements', importance: 3, urgency: 3 });
    expect([first.status, second.status]).toEqual([201, 201]);

    // Faire, renommer, revoir la priorité, déplacer
    expect((await http().patch(`/v2/tasks/${first.body.id}/complete`).set(as(alice))).status).toBe(200);
    expect(
      (
        await http()
          .patch(`/v2/tasks/${second.body.id}/rename`)
          .set(as(alice))
          .send({ title: 'Étirements du soir' })
      ).status,
    ).toBe(200);
    expect(
      (
        await http()
          .patch(`/v2/tasks/${second.body.id}/reprioritize`)
          .set(as(alice))
          .send({ importance: 3, urgency: 4 })
      ).status,
    ).toBe(200);
    const moved = await http().patch(`/v2/tasks/${second.body.id}/move`).set(as(alice)).send({ objectiveId });
    expect(moved.body).toMatchObject({ id: second.body.id, objectiveId });

    const renamed = await http()
      .patch(`/v2/objectives/${objectiveId}/rename`)
      .set(as(alice))
      .send({ title: 'Courir le marathon de Paris' });
    expect(renamed.body).toMatchObject({ id: objectiveId, title: 'Courir le marathon de Paris' });
    const withoutDeadline = await http()
      .patch(`/v2/objectives/${objectiveId}/remove-deadline`)
      .set(as(alice));
    expect(withoutDeadline.body).toMatchObject({ id: objectiveId, dueDate: null });

    const [root] = (await tree(alice)).objectives;
    expect(root).toMatchObject({ id: objectiveId, title: 'Courir le marathon de Paris' });
    expect(root.subObjectives.map((sub) => sub.id)).toEqual([stage.body.id]);
    expect(root.subObjectives[0].tasks).toEqual([expect.objectContaining({ id: first.body.id, done: true })]);
    expect(root.tasks).toEqual([
      expect.objectContaining({ id: second.body.id, title: 'Étirements du soir', done: false }),
    ]);

    const focus = await http().get('/v2/tasks/today-focus').set(as(alice));
    expect(focus.body.map((task: { id: string }) => task.id)).toEqual([second.body.id, first.body.id]);

    // Isolation
    expect(await tree(mallory)).toEqual({ objectives: [] });
    expect(
      (await http().patch(`/v2/objectives/${objectiveId}/rename`).set(as(mallory)).send({ title: 'Volé' }))
        .status,
    ).toBe(404);
    expect((await http().patch(`/v2/tasks/${first.body.id}/reopen`).set(as(mallory))).status).toBe(404);
    expect((await http().get(`/v2/objectives/${objectiveId}/conversation`).set(as(mallory))).status).toBe(
      404,
    );
    expect((await http().get(`/v2/objectives/${objectiveId}/assistant`).set(as(mallory))).status).toBe(404);

    // L'assistant : lecture de l'arbre, puis ajout d'un pas avec l'accord d'Alice
    ai.willRespond(
      ai.toolCalls({ id: 'call-1', name: 'getObjectiveTree', arguments: { id: objectiveId } }),
      ai.toolCalls({
        id: 'call-2',
        name: 'createTask',
        arguments: { objectiveId: stage.body.id, title: 'Fractionné', importance: 4, urgency: 3 },
      }),
      ai.text('Je te propose un fractionné, il est ajouté.'),
    );

    expect(
      (
        await http()
          .post(`/v2/objectives/${objectiveId}/assistant/messages`)
          .set(as(alice))
          .send({ message: 'Que faire ensuite ?' })
      ).status,
    ).toBe(202);
    const waiting = await waitForStatus(objectiveId, alice.authorization, 'awaiting-permission');
    expect(waiting.pendingToolCall).toMatchObject({ id: 'call-2', name: 'createTask' });

    expect(
      (
        await http()
          .post(`/v2/objectives/${objectiveId}/assistant/permission`)
          .set(as(alice))
          .send({ granted: true, toolCallId: 'call-2' })
      ).status,
    ).toBe(202);
    const done = await waitForStatus(objectiveId, alice.authorization, 'ready');
    expect(done.lastRegisteredMessage).toMatchObject({
      sender: 'AI',
      content: 'Je te propose un fractionné, il est ajouté.',
    });

    const conversation = await http().get(`/v2/objectives/${objectiveId}/conversation`).set(as(alice));
    expect(conversation.body.messages.map((message: { sender: string }) => message.sender)).toEqual([
      alice.id,
      'AI',
    ]);

    expect(titles(await tree(alice))).toContain('Fractionné');

    // Session : renouveler, se déconnecter
    const refreshed = await http().post('/v2/auth/refresh').send({ refreshToken: alice.refreshToken });
    expect(refreshed.status).toBe(200);
    const renewed = `Bearer ${refreshed.body.session.accessToken}`;
    expect((await http().get('/v2/auth/me').set('Authorization', renewed)).body.email).toBe(alice.email);
    expect((await http().post('/v2/auth/logout').set('Authorization', renewed)).status).toBe(204);
  });

  it('supprime un pas, une étape puis un objectif et sa conversation, au nom de sa propriétaire seulement', async () => {
    const alice = await register('alice');
    const mallory = await register('mallory');
    const as = (who: { authorization: string }) => ({ Authorization: who.authorization });
    const aliceTitles = async () => titles(await tree(alice));

    const objectiveId = (await http().post('/v2/objectives').set(as(alice)).send({ title: 'Objectif' })).body
      .id as string;
    const stage = await http()
      .post(`/v2/objectives/${objectiveId}/sub-objectives`)
      .set(as(alice))
      .send({ title: 'Étape' });
    const addTask = (holderId: string, title: string) =>
      http()
        .post(`/v2/objectives/${holderId}/tasks`)
        .set(as(alice))
        .send({ title, importance: 3, urgency: 3 });
    const first = await addTask(stage.body.id, 'Premier pas');
    await addTask(stage.body.id, 'Deuxième pas');
    await addTask(objectiveId, 'Pas sur l’objectif');

    ai.willRespond(ai.text('Bonjour.'));
    await http()
      .post(`/v2/objectives/${objectiveId}/assistant/messages`)
      .set(as(alice))
      .send({ message: 'Salut' });
    await waitForStatus(objectiveId, alice.authorization, 'ready');

    // Rien ne bouge au nom de quelqu'un d'autre
    expect((await http().delete(`/v2/tasks/${first.body.id}`).set(as(mallory))).status).toBe(404);
    expect((await http().delete(`/v2/objectives/${stage.body.id}`).set(as(mallory))).status).toBe(404);
    expect((await http().delete(`/v2/objectives/${objectiveId}`).set(as(mallory))).status).toBe(404);
    await expect(aliceTitles()).resolves.toEqual([
      'Objectif',
      'Étape',
      'Premier pas',
      'Deuxième pas',
      'Pas sur l’objectif',
    ]);

    // Un pas, puis une étape et ce qu'elle porte
    expect((await http().delete(`/v2/tasks/${first.body.id}`).set(as(alice))).status).toBe(204);
    await expect(aliceTitles()).resolves.toEqual(['Objectif', 'Étape', 'Deuxième pas', 'Pas sur l’objectif']);

    expect((await http().delete(`/v2/objectives/${stage.body.id}`).set(as(alice))).status).toBe(204);
    await expect(aliceTitles()).resolves.toEqual(['Objectif', 'Pas sur l’objectif']);
    expect((await http().get(`/v2/objectives/${objectiveId}/conversation`).set(as(alice))).status).toBe(200);

    // L'objectif, sa conversation et son assistant
    expect((await http().delete(`/v2/objectives/${objectiveId}`).set(as(alice))).status).toBe(204);
    await expect(aliceTitles()).resolves.toEqual([]);
    expect((await http().get(`/v2/objectives/${objectiveId}/conversation`).set(as(alice))).status).toBe(404);
    expect((await http().get(`/v2/objectives/${objectiveId}/assistant`).set(as(alice))).status).toBe(404);
    expect((await http().delete(`/v2/objectives/${objectiveId}`).set(as(alice))).status).toBe(404);
  });

  it('partage un objectif : inviter, accepter, puis écrire dans l’arbre de sa propriétaire', async () => {
    const alice = await register('alice');
    const bob = await register('bob');
    const mallory = await register('mallory');
    const as = (who: { authorization: string }) => ({ Authorization: who.authorization });
    const outbox = (app.get(EmailSender, { strict: false }) as InMemoryEmailSender).outbox;

    const objectiveId = (
      await http().post('/v2/objectives').set(as(alice)).send({ title: 'Courir un marathon' })
    ).body.id as string;
    const stage = await http()
      .post(`/v2/objectives/${objectiveId}/sub-objectives`)
      .set(as(alice))
      .send({ title: 'Préparer le corps' });
    const invitationsOf = `/v2/objectives/${objectiveId}/invitations`;

    // Inviter est réservé aux comptes premium et admin.
    const refused = await http()
      .post(invitationsOf)
      .set(as(alice))
      .send({ email: bob.email, right: 'write' });
    expect([refused.status, refused.body.error.code]).toEqual([403, 'FORBIDDEN']);

    // Seul le serveur écrit les rôles ; le jeton suivant d'Alice les porte.
    const promoted = await app
      .get(SupabaseClientDataAccess, { strict: false })
      .clientInstance.auth.admin.updateUserById(alice.id, { app_metadata: { roles: ['premium'] } });
    expect(promoted.error).toBeNull();
    const renewed = await http().post('/v2/auth/refresh').send({ refreshToken: alice.refreshToken });
    const premiumAlice = { authorization: `Bearer ${renewed.body.session.accessToken}` };
    expect((await http().get('/v2/auth/me').set(as(premiumAlice))).body.roles).toEqual(['premium']);

    // Inviter déclenche un workflow : la route prend la demande (202), et l'issue arrive par
    // l'événement que le workflow publie.
    const request = async (email: string, right: string, target = invitationsOf) => {
      const response = await http().post(target).set(as(premiumAlice)).send({ email, right });
      expect(response.status).toBe(202);
      expect(Object.keys(response.body)).toEqual(['requestId']);
      const requestId = response.body.requestId as string;

      return vi.waitFor(
        () => {
          const outcome = published.find(
            (event) => (event.payload as { requestId?: string }).requestId === requestId,
          );
          expect(outcome, `l'issue de la demande ${requestId}`).toBeDefined();
          return outcome as InvitationOutcomeEvent;
        },
        { timeout: 3_000, interval: 20 },
      );
    };
    /** L'invitation en attente de cette adresse, telle que la propriétaire la lit. */
    const pendingInvitation = async (email: string) => {
      const participants = await http()
        .get(`/v2/bff/objectives/${objectiveId}/participants`)
        .set(as(premiumAlice));
      const pending = participants.body.pendingInvitations as Array<{ id: string; email: string }>;
      return pending.find((invitation) => invitation.email === email) as {
        id: string;
        email: string;
        right: string;
        createdAt: string;
      };
    };

    // Bob a un compte à cette adresse (écrite autrement) : aucun e-mail ne part.
    const sent = outbox.length;
    const invitedBob = await request(` ${bob.email.toUpperCase()} `, 'write');
    expect(invitedBob).toMatchObject({
      type: 'collaboration-invitation.invitation.succeeded',
      payload: { userId: alice.id, objectiveId },
    });
    expect(outbox).toHaveLength(sent);
    const invited = await pendingInvitation(bob.email);
    expect(invited).toMatchObject({ email: bob.email, right: 'write' });
    const invitationId = invited.id;

    // Une adresse sans compte reçoit un e-mail, et l'issue est la même.
    const stranger = `sans-compte-${Date.now()}@apex.test`;
    const invitedStrangerOutcome = await request(stranger, 'read');
    expect(invitedStrangerOutcome.type).toBe(invitedBob.type);
    expect(Object.keys(invitedStrangerOutcome.payload).sort()).toEqual(
      Object.keys(invitedBob.payload).sort(),
    );
    const composed = await app.get(InvitationEmailComposer, { strict: false }).compose({
      invitedBy: { name: alice.email, email: alice.email },
      objectiveTitle: 'Courir un marathon',
    });
    expect(outbox.slice(sent)).toEqual([{ to: stranger, ...composed }]);
    const invitedStranger = await pendingInvitation(stranger);

    // Les mêmes refus que sur les doublures : déjà invitée, soi-même, une étape. Le workflow les publie.
    const codeOf = async (email: string, target = invitationsOf) => {
      const outcome = await request(email, 'read', target);
      return [outcome.type, (outcome.payload as { code?: string }).code];
    };
    const failed = 'collaboration-invitation.invitation.failed';
    await expect(codeOf(bob.email)).resolves.toEqual([failed, 'ALREADY_INVITED']);
    await expect(codeOf(alice.email)).resolves.toEqual([failed, 'CANNOT_INVITE_YOURSELF']);
    await expect(codeOf(mallory.email, `/v2/objectives/${stage.body.id}/invitations`)).resolves.toEqual([
      failed,
      'NOT_A_MAIN_OBJECTIVE',
    ]);

    // Tant qu'il n'a pas accepté, Bob ne voit que l'invitation.
    const received = await http().get('/v2/bff/invitations').set(as(bob));
    expect(received.body.invitations).toEqual([
      {
        id: invitationId,
        objectiveTitle: 'Courir un marathon',
        right: 'write',
        invitedBy: { name: alice.email, email: alice.email },
        createdAt: invited.createdAt,
      },
    ]);
    expect((await http().get('/v2/bff/shared-objective-tree').set(as(bob))).body).toEqual({ objectives: [] });
    const addStep = (who: { authorization: string }, title: string) =>
      http()
        .post(`/v2/objectives/${stage.body.id}/tasks`)
        .set(as(who))
        .send({ title, importance: 4, urgency: 2 });
    expect((await addStep(bob, 'Trop tôt')).status).toBe(404);

    // Accepter : seule l'adresse invitée le peut.
    const stolen = await http().post(`/v2/invitations/${invitationId}/accept`).set(as(mallory));
    expect([stolen.status, stolen.body.error.code]).toEqual([404, 'INVITATION_NOT_FOUND']);
    const accepted = await http().post(`/v2/invitations/${invitationId}/accept`).set(as(bob));
    expect([accepted.status, accepted.body]).toEqual([200, { objectiveId, right: 'write' }]);
    expect((await http().get('/v2/bff/invitations').set(as(bob))).body).toEqual({ invitations: [] });

    // Écrire : le pas de Bob entre dans l'arbre d'Alice.
    const step = await addStep(bob, 'Courir 5 km');
    expect(step.status).toBe(201);
    expect((await http().patch(`/v2/tasks/${step.body.id}/complete`).set(as(bob))).status).toBe(200);
    expect(titles(await tree(premiumAlice))).toEqual([
      'Courir un marathon',
      'Préparer le corps',
      'Courir 5 km',
    ]);

    // L'arbre partagé de Bob le montre, avec son droit et sa propriétaire ; son propre arbre reste vide.
    const shared = (await http().get('/v2/bff/shared-objective-tree').set(as(bob))).body.objectives;
    expect(shared).toHaveLength(1);
    expect(shared[0]).toMatchObject({
      id: objectiveId,
      right: 'write',
      owner: { name: alice.email, email: alice.email },
      subObjectives: [{ id: stage.body.id, tasks: [{ id: step.body.id, title: 'Courir 5 km', done: true }] }],
    });
    expect(await tree(bob)).toEqual({ objectives: [] });

    // Les participants, lus par le collaborateur : sans les invitations en attente.
    const participants = await http().get(`/v2/bff/objectives/${objectiveId}/participants`).set(as(bob));
    expect(participants.body).toEqual({
      owner: { id: alice.id, name: alice.email, email: alice.email },
      collaborators: [{ id: bob.id, name: bob.email, email: bob.email, right: 'write' }],
      pendingInvitations: [],
    });
    const forOwner = await http().get(`/v2/bff/objectives/${objectiveId}/participants`).set(as(premiumAlice));
    expect(forOwner.body.pendingInvitations).toEqual([
      {
        id: invitedStranger.id,
        email: stranger,
        right: 'read',
        createdAt: invitedStranger.createdAt,
      },
    ]);

    // Ce qui reste à la propriétaire, et à personne d'autre.
    const erased = await http().delete(`/v2/objectives/${objectiveId}`).set(as(bob));
    expect([erased.status, erased.body.error.code]).toEqual([403, 'OWNER_ONLY']);
    expect((await addStep(mallory, 'Volé')).status).toBe(404);
    expect((await http().get(`/v2/objectives/${objectiveId}/conversation`).set(as(bob))).status).toBe(404);

    // La collaboration répond avec ses mots : une personne étrangère n'y trouve ni l'invitation en
    // attente, ni le collaborateur ; et la propriétaire, qui n'est pas collaboratrice, n'a rien à quitter.
    const cancelled = await http().delete(`${invitationsOf}/${invitedStranger.id}`).set(as(mallory));
    expect([cancelled.status, cancelled.body.error.code]).toEqual([404, 'INVITATION_NOT_FOUND']);
    const removed = await http()
      .delete(`/v2/objectives/${objectiveId}/collaborators/${bob.id}`)
      .set(as(mallory));
    expect([removed.status, removed.body.error.code]).toEqual([404, 'COLLABORATOR_NOT_FOUND']);
    const ownerLeaves = await http().post(`/v2/objectives/${objectiveId}/leave`).set(as(premiumAlice));
    expect([ownerLeaves.status, ownerLeaves.body.error.code]).toEqual([404, 'COLLABORATOR_NOT_FOUND']);

    // Un droit changé compte dès la requête suivante ; après son départ, Bob n'est plus personne ici.
    const changed = await http()
      .patch(`/v2/objectives/${objectiveId}/collaborators/${bob.id}/change-right`)
      .set(as(premiumAlice))
      .send({ right: 'read' });
    expect([changed.status, changed.body]).toEqual([200, { id: bob.id, right: 'read' }]);
    const readOnly = await http().patch(`/v2/tasks/${step.body.id}/reopen`).set(as(bob));
    expect([readOnly.status, readOnly.body.error.code]).toEqual([403, 'WRITE_RIGHT_REQUIRED']);

    expect((await http().post(`/v2/objectives/${objectiveId}/leave`).set(as(bob))).status).toBe(204);
    expect((await http().patch(`/v2/tasks/${step.body.id}/reopen`).set(as(bob))).status).toBe(404);
    expect((await http().get('/v2/bff/shared-objective-tree').set(as(bob))).body).toEqual({ objectives: [] });
    expect(titles(await tree(premiumAlice))).toContain('Courir 5 km');
  });
});

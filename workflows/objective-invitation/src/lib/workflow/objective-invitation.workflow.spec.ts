import { InMemoryAuthorization } from '@org/authorization';
import { SequentialIdGenerator } from '@org/chore/testing';
import { InMemoryEmailSender } from '@org/email';
import type { BusEvent } from '@org/event-bus';
import { Invitation } from '@org/invitation';
import {
  InMemoryAddInvitationCommand,
  InMemoryGetInvitationQuery,
  InMemoryRemoveInvitationCommand,
} from '@org/invitation/testing';
import { createInMemoryObjectiveInfrastructure, seedObjective } from '@org/objective/testing';
import { InMemoryGetUserByEmailQuery } from '@org/user/testing';
import { InMemoryWorkflowStateStore } from '@org/workflow-runtime';
import { CollaborationService } from '../collaboration/collaboration.service';
import { EmailService } from '../email/email.service';
import { InvitationService } from '../invitation/invitation.service';
import { ObjectiveService } from '../objective/objective.service';
import { UserService } from '../user/user.service';
import type { InvitationContext } from './machine';
import { ObjectiveInvitationWorkflow } from './objective-invitation.workflow';

const LATER = Date.now() + 24 * 60 * 60 * 1000;

describe('ObjectiveInvitationWorkflow', () => {
  const setup = () => {
    const { db, isMainObjectiveQuery } = createInMemoryObjectiveInfrastructure();
    const addInvitation = new InMemoryAddInvitationCommand(
      ({ type, id }) => type !== 'objective' || db.objectives.has(id),
    );
    // Comme la base : un objectif supprimé emporte ses invitations.
    db.onObjectiveDeleted(({ id }) => addInvitation.deleteAllOn({ type: 'objective', id }));
    const { invitations } = addInvitation;
    const removeInvitation = new InMemoryRemoveInvitationCommand(invitations);
    const accounts: { id: string; email: string; confirmed?: boolean }[] = [
      { id: 'alice', email: 'alice@apex.test' },
      { id: 'bilal', email: 'Bilal@apex.test' },
    ];
    const authorization = new InMemoryAuthorization();
    const emailSender = new InMemoryEmailSender();
    const workflowStates = new InMemoryWorkflowStateStore<InvitationContext>();
    const objectiveService = new ObjectiveService(isMainObjectiveQuery);
    const idGenerator = new SequentialIdGenerator('id');
    const events: BusEvent[] = [];
    /** Un serveur : le même stockage, une mémoire à lui. */
    const startServer = () =>
      new ObjectiveInvitationWorkflow({
        objectiveService,
        userService: new UserService(new InMemoryGetUserByEmailQuery(() => accounts)),
        invitationService: new InvitationService(
          addInvitation,
          new InMemoryGetInvitationQuery(invitations),
          removeInvitation,
        ),
        collaborationService: new CollaborationService(authorization),
        emailService: new EmailService(emailSender),
        idGenerator,
        workflowStates,
        eventPublisher: { publish: async (event) => void events.push(event) },
      });
    const workflow = startServer();
    seedObjective(db, { id: 'o1', ownerId: 'alice' });
    seedObjective(db, { id: 'etape', ownerId: 'alice', parentId: 'o1' });

    /** L'événement, et le seul, qui donne l'issue de cette demande. */
    const outcomeOf = async (request: ReturnType<ObjectiveInvitationWorkflow['accept']>) => {
      const result = await request;
      if (!result.success) throw new Error(result.error.message);
      const { requestId } = result.data;
      const outcome = await vi.waitFor(() => {
        const found = events.filter(
          (event) => (event.payload as { requestId: string }).requestId === requestId,
        );
        expect(found).toHaveLength(1);
        return found[0];
      });
      return { requestId, outcome };
    };
    const invite = (recipient = 'bilal@apex.test', objectiveId = 'o1') =>
      outcomeOf(workflow.invite({ userId: 'alice', objectiveId, recipient, right: 'read' }));
    /** Alice a invité Bilal : l'id de l'invitation. */
    const invited = async () => {
      await invite();
      return invitations[0].id;
    };
    /** Une invitation présente dans la table seule, sans instance. */
    const seedInvitation = (id: string, recipient: string, resource = { type: 'objective', id: 'o1' }) =>
      addInvitation.execute(new Invitation(id, recipient, resource, 'read'));
    const readers = () =>
      authorization.listUsers({ relation: 'reader', resource: { type: 'objective', id: 'o1' } });

    return {
      db,
      objectiveService,
      addInvitation,
      removeInvitation,
      invitations,
      accounts,
      authorization,
      emailSender,
      workflowStates,
      events,
      workflow,
      startServer,
      outcomeOf,
      invite,
      invited,
      seedInvitation,
      readers,
    };
  };

  describe('inviter', () => {
    it("invite sur l'objectif et annonce l'invitation faite", async () => {
      const { invitations, invite } = setup();

      const { requestId, outcome } = await invite();

      expect(invitations).toMatchObject([
        { recipient: 'bilal@apex.test', resource: { type: 'objective', id: 'o1' }, right: 'read' },
      ]);
      expect(outcome).toEqual({
        id: expect.any(String),
        type: 'objective-invitation.succeeded',
        payload: { requestId, userId: 'alice', objectiveId: 'o1', invitationId: invitations[0].id },
      });
    });

    it("n'écrit pas au titulaire d'un compte confirmé : il verra l'invitation dans l'application", async () => {
      const { emailSender, invite } = setup();

      expect((await invite(' BILAL@Apex.test ')).outcome.type).toBe('objective-invitation.succeeded');

      expect(emailSender.sent).toEqual([]);
    });

    it.each(['sans compte', 'dont le compte n’est pas confirmé'])(
      "invite aussi une adresse %s, et lui écrit une fois pour l'inviter à rejoindre Apex",
      async (account) => {
        const { accounts, emailSender, invitations, invite } = setup();
        if (account !== 'sans compte') {
          accounts.push({ id: 'chloe', email: 'chloe@apex.test', confirmed: false });
        }

        const { requestId, outcome } = await invite('chloe@apex.test');

        // Le même événement que pour une adresse qui a un compte : rien ne dit à Alice qu'un e-mail est parti.
        expect(outcome).toEqual({
          id: expect.any(String),
          type: 'objective-invitation.succeeded',
          payload: { requestId, userId: 'alice', objectiveId: 'o1', invitationId: invitations[0].id },
        });
        expect(invitations).toMatchObject([{ recipient: 'chloe@apex.test' }]);
        expect(emailSender.sent).toEqual([
          {
            to: 'chloe@apex.test',
            subject: expect.stringContaining('Apex'),
            text: expect.stringContaining('https://todo-30edf.web.app/'),
            html: expect.stringContaining('href="https://todo-30edf.web.app/"'),
            idempotencyKey: `objective-invitation/${invitations[0].id}`,
          },
        ]);

        // La réinviter est refusé, sans second e-mail.
        expect((await invite('chloe@apex.test')).outcome.payload).toMatchObject({ code: 'ALREADY_INVITED' });
        expect(emailSender.sent).toHaveLength(1);
      },
    );

    it("n'écrit à personne quand l'invitation est refusée ou n'a pas pu s'enregistrer", async () => {
      const { addInvitation, emailSender, invite } = setup();

      await invite('chloe@apex.test', 'supprime');
      vi.spyOn(addInvitation, 'execute').mockRejectedValue(new Error('base injoignable'));
      await invite('chloe@apex.test');

      expect(emailSender.sent).toEqual([]);
    });

    it("défait l'invitation quand l'e-mail ne part pas, et inviter de nouveau n'en fait qu'une", async () => {
      const { workflow, emailSender, invitations, invite } = setup();
      vi.spyOn(emailSender, 'send').mockRejectedValueOnce(new Error('service injoignable'));

      const { requestId, outcome } = await invite('chloe@apex.test');

      expect(outcome).toEqual({
        id: expect.any(String),
        type: 'objective-invitation.failed',
        payload: {
          requestId,
          userId: 'alice',
          objectiveId: 'o1',
          code: 'FAIL_TO_SEND_INVITATION',
          message: expect.stringContaining('service injoignable'),
        },
      });
      expect(invitations).toEqual([]);
      await vi.waitFor(() => expect(workflow.activeInstanceCount).toBe(0));

      expect((await invite('chloe@apex.test')).outcome.type).toBe('objective-invitation.succeeded');
      expect(invitations).toHaveLength(1);
      expect(emailSender.sent).toHaveLength(1);
    });

    it("n'annonce pas que l'invitation est défaite quand elle n'a pas pu s'effacer : elle peut s'annuler", async () => {
      const { workflow, emailSender, removeInvitation, invitations, invite, outcomeOf } = setup();
      vi.spyOn(emailSender, 'send').mockRejectedValue(new Error('service injoignable'));
      vi.spyOn(removeInvitation, 'execute').mockRejectedValueOnce(new Error('base injoignable'));

      const { outcome } = await invite('chloe@apex.test');

      expect(outcome.payload).toMatchObject({ code: 'UNKNOWN_ERROR', message: 'base injoignable' });
      expect(invitations).toHaveLength(1);
      const cancellation = { userId: 'alice', objectiveId: 'o1', invitationId: invitations[0].id };
      expect((await outcomeOf(workflow.cancel(cancellation))).outcome.type).toBe(
        'objective-invitation.cancel.succeeded',
      );
      expect(invitations).toEqual([]);
    });

    it('répond INVITATION_NOT_FOUND à une réponse reçue pendant un envoi qui échoue', async () => {
      const { workflow, emailSender, invitations, outcomeOf } = setup();
      let failSending = (): void => undefined;
      vi.spyOn(emailSender, 'send').mockReturnValue(
        new Promise((_, reject) => (failSending = () => reject(new Error('service injoignable')))),
      );
      await workflow.invite({
        userId: 'alice',
        objectiveId: 'o1',
        recipient: 'chloe@apex.test',
        right: 'read',
      });
      await vi.waitFor(() => expect(emailSender.send).toHaveBeenCalled());

      const cancellation = outcomeOf(
        workflow.cancel({ userId: 'alice', objectiveId: 'o1', invitationId: invitations[0].id }),
      );
      failSending();

      expect((await cancellation).outcome.payload).toMatchObject({ code: 'INVITATION_NOT_FOUND' });
      expect(invitations).toEqual([]);
    });

    it("garde une annulation reçue pendant l'envoi, et la traite ensuite", async () => {
      const { workflow, emailSender, invitations, outcomeOf } = setup();
      let finishSending = (): void => undefined;
      vi.spyOn(emailSender, 'send').mockReturnValue(new Promise((resolve) => (finishSending = resolve)));
      await workflow.invite({
        userId: 'alice',
        objectiveId: 'o1',
        recipient: 'chloe@apex.test',
        right: 'read',
      });
      await vi.waitFor(() => expect(emailSender.send).toHaveBeenCalled());

      const cancellation = outcomeOf(
        workflow.cancel({ userId: 'alice', objectiveId: 'o1', invitationId: invitations[0].id }),
      );
      finishSending();

      expect((await cancellation).outcome.type).toBe('objective-invitation.cancel.succeeded');
      expect(invitations).toEqual([]);
    });

    it("rend l'id de la demande sans attendre son issue", async () => {
      const { workflow, objectiveService, invitations, events } = setup();
      vi.spyOn(objectiveService, 'isMainObjective').mockReturnValue(new Promise(() => undefined));

      await expect(
        workflow.invite({
          userId: 'alice',
          objectiveId: 'o1',
          recipient: 'bilal@apex.test',
          right: 'read',
        }),
      ).resolves.toEqual({ success: true, data: { requestId: expect.any(String) } });

      expect(invitations).toEqual([]);
      expect(events).toEqual([]);
    });

    it.each([
      ['sa propre adresse', 'alice@apex.test', 'o1', 'CANNOT_INVITE_YOURSELF'],
      ['sa propre adresse, écrite autrement', ' Alice@Apex.test', 'o1', 'CANNOT_INVITE_YOURSELF'],
      ['une adresse déjà invitée', 'carole@apex.test', 'o1', 'ALREADY_INVITED'],
      ["un objectif qui n'existe plus", 'bilal@apex.test', 'supprime', 'OBJECTIVE_NOT_FOUND'],
      ['une étape', 'bilal@apex.test', 'etape', 'OBJECTIVE_NOT_FOUND'],
    ])("annonce l'échec pour %s, et l'instance finit", async (_, recipient, objectiveId, code) => {
      const { workflow, invitations, invite } = setup();
      await invite('carole@apex.test');

      const { requestId, outcome } = await invite(recipient, objectiveId);

      expect(outcome).toEqual({
        id: expect.any(String),
        type: 'objective-invitation.failed',
        payload: { requestId, userId: 'alice', objectiveId, code, message: expect.any(String) },
      });
      expect(invitations).toHaveLength(1);
      // Il ne reste que celle de Carole, qui attend sa réponse.
      await vi.waitFor(() => expect(workflow.activeInstanceCount).toBe(1));
    });

    it.each(['bilal@apex.test', ' BILAL@Apex.test '])(
      "n'invite pas un collaborateur (« %s »), dont le droit ne change pas, mais l'invite sur un autre objectif",
      async (recipient) => {
        const { db, workflow, invitations, invite, invited, outcomeOf, readers } = setup();
        seedObjective(db, { id: 'o2', ownerId: 'alice' });
        await outcomeOf(workflow.accept({ userId: 'bilal', invitationId: await invited() }));

        const { requestId, outcome } = await invite(recipient);

        expect(outcome).toEqual({
          id: expect.any(String),
          type: 'objective-invitation.failed',
          payload: {
            requestId,
            userId: 'alice',
            objectiveId: 'o1',
            code: 'ALREADY_COLLABORATOR',
            message: expect.any(String),
          },
        });
        expect(invitations).toEqual([]);
        await expect(readers()).resolves.toEqual(['bilal']);
        await vi.waitFor(() => expect(workflow.activeInstanceCount).toBe(0));

        expect((await invite(recipient, 'o2')).outcome.type).toBe('objective-invitation.succeeded');
      },
    );

    it("n'invite pas quand on ne peut pas savoir si la personne collabore déjà", async () => {
      const { authorization, invitations, invite } = setup();
      vi.spyOn(authorization, 'check').mockRejectedValue(new Error('OpenFGA injoignable'));

      const { outcome } = await invite();

      expect(outcome.payload).toMatchObject({ code: 'UNKNOWN_ERROR', message: 'OpenFGA injoignable' });
      expect(invitations).toEqual([]);
    });

    it('annonce UNKNOWN_ERROR pour une panne', async () => {
      const { addInvitation, invite } = setup();
      vi.spyOn(addInvitation, 'execute').mockRejectedValue(new Error('base injoignable'));

      const { outcome } = await invite();

      expect(outcome.payload).toMatchObject({ code: 'UNKNOWN_ERROR', message: 'base injoignable' });
    });

    it("n'invite pas sur un objectif supprimé juste avant l'enregistrement, et l'instance finit", async () => {
      const { db, workflow, addInvitation, invitations, invite } = setup();
      const add = addInvitation.execute.bind(addInvitation);
      vi.spyOn(addInvitation, 'execute').mockImplementation((invitation) => {
        db.deleteObjective('o1');
        return add(invitation);
      });

      const { outcome } = await invite();

      expect(outcome).toMatchObject({
        type: 'objective-invitation.failed',
        payload: { objectiveId: 'o1', code: 'OBJECTIVE_NOT_FOUND' },
      });
      expect(invitations).toEqual([]);
      await vi.waitFor(() => expect(workflow.activeInstanceCount).toBe(0));
    });

    it("laisse répondre à une invitation écrite dont l'écriture a semblé échouer", async () => {
      const { workflow, addInvitation, invitations, invite, outcomeOf } = setup();
      vi.spyOn(addInvitation, 'execute').mockImplementationOnce(async (invitation) => {
        invitations.push(invitation);
        throw new Error('réponse perdue');
      });
      expect((await invite()).outcome.payload).toMatchObject({ code: 'UNKNOWN_ERROR' });

      const { outcome } = await outcomeOf(
        workflow.accept({ userId: 'bilal', invitationId: invitations[0].id }),
      );

      expect(outcome.type).toBe('objective-invitation.accept.succeeded');
    });
  });

  describe('répondre', () => {
    it("accepter fait de l'invité un collaborateur en lecture, efface l'invitation, et l'annonce", async () => {
      const { workflow, invitations, invited, outcomeOf, readers } = setup();
      const invitationId = await invited();

      const { requestId, outcome } = await outcomeOf(workflow.accept({ userId: 'bilal', invitationId }));

      await expect(readers()).resolves.toEqual(['bilal']);
      expect(invitations).toEqual([]);
      expect(outcome).toEqual({
        id: expect.any(String),
        type: 'objective-invitation.accept.succeeded',
        payload: { requestId, userId: 'bilal', invitationId, objectiveId: 'o1' },
      });
      await vi.waitFor(() => expect(workflow.activeInstanceCount).toBe(0));
    });

    it("refuser efface l'invitation sans rien donner, et le propriétaire peut inviter de nouveau", async () => {
      const { workflow, invitations, invite, invited, outcomeOf, readers } = setup();
      const invitationId = await invited();

      const { requestId, outcome } = await outcomeOf(workflow.decline({ userId: 'bilal', invitationId }));

      expect(outcome).toEqual({
        id: expect.any(String),
        type: 'objective-invitation.decline.succeeded',
        payload: { requestId, userId: 'bilal', invitationId, objectiveId: 'o1' },
      });
      expect(invitations).toEqual([]);
      await expect(readers()).resolves.toEqual([]);
      await vi.waitFor(() => expect(workflow.activeInstanceCount).toBe(0));
      expect((await invite()).outcome.type).toBe('objective-invitation.succeeded');
    });

    it("un compte ne répond à l'invitation faite à son adresse qu'une fois celle-ci confirmée", async () => {
      const { workflow, accounts, invitations, invite, outcomeOf, readers } = setup();
      await invite('chloe@apex.test');
      const chloe = { id: 'chloe', email: 'chloe@apex.test', confirmed: false };
      accounts.push(chloe);
      const answer = { userId: 'chloe', invitationId: invitations[0].id };

      for (const early of [workflow.accept(answer), workflow.decline(answer)]) {
        expect((await outcomeOf(early)).outcome.payload).toMatchObject({ code: 'INVITATION_NOT_FOUND' });
      }
      await expect(readers()).resolves.toEqual([]);

      chloe.confirmed = true;
      expect((await outcomeOf(workflow.accept(answer))).outcome.type).toBe(
        'objective-invitation.accept.succeeded',
      );
      await expect(readers()).resolves.toEqual(['chloe']);
    });

    it("rend l'id de la réponse sans attendre son issue", async () => {
      const { workflow, objectiveService, events, invited } = setup();
      const invitationId = await invited();
      vi.spyOn(objectiveService, 'isMainObjective').mockReturnValue(new Promise(() => undefined));

      await expect(workflow.accept({ userId: 'bilal', invitationId })).resolves.toEqual({
        success: true,
        data: { requestId: expect.any(String) },
      });
      expect(events).toHaveLength(1);
    });

    it.each(['accept', 'decline'] as const)(
      "%s : la réponse de quelqu'un d'autre est rejetée, et l'invitation attend toujours celle de l'invité",
      async (gesture) => {
        const { workflow, invitations, invited, outcomeOf, readers } = setup();
        const invitationId = await invited();

        const { requestId, outcome } = await outcomeOf(workflow[gesture]({ userId: 'alice', invitationId }));

        expect(outcome).toEqual({
          id: expect.any(String),
          type: `objective-invitation.${gesture}.failed`,
          payload: {
            requestId,
            userId: 'alice',
            invitationId,
            code: 'INVITATION_NOT_FOUND',
            message: expect.any(String),
          },
        });
        expect(invitations).toHaveLength(1);
        await expect(readers()).resolves.toEqual([]);

        const bilal = await outcomeOf(workflow[gesture]({ userId: 'bilal', invitationId }));
        expect(bilal.outcome.type).toBe(`objective-invitation.${gesture}.succeeded`);
      },
    );

    it.each(['accept', 'decline'] as const)(
      '%s : une invitation inconnue est rejetée, sans créer d’instance',
      async (gesture) => {
        const { workflow, workflowStates, outcomeOf } = setup();
        const save = vi.spyOn(workflowStates, 'save');

        const { requestId, outcome } = await outcomeOf(
          workflow[gesture]({ userId: 'bilal', invitationId: 'inconnue' }),
        );

        expect(outcome).toMatchObject({
          type: `objective-invitation.${gesture}.failed`,
          payload: { requestId, userId: 'bilal', invitationId: 'inconnue', code: 'INVITATION_NOT_FOUND' },
        });
        expect(workflow.activeInstanceCount).toBe(0);
        expect(save).not.toHaveBeenCalled();
      },
    );

    it('ne répond pas à une invitation qui porte sur autre chose qu’un objectif', async () => {
      const { workflow, invitations, seedInvitation, outcomeOf } = setup();
      await seedInvitation('document', 'bilal@apex.test', { type: 'document', id: 'o1' });

      const { outcome } = await outcomeOf(workflow.accept({ userId: 'bilal', invitationId: 'document' }));

      expect(outcome.payload).toMatchObject({ code: 'INVITATION_NOT_FOUND' });
      expect(invitations).toHaveLength(1);
    });

    it.each(['accept', 'decline'] as const)(
      "%s : l'invitation est partie avec son objectif, et l'instance finit",
      async (gesture) => {
        const { db, workflow, invitations, invited, outcomeOf, readers } = setup();
        const invitationId = await invited();
        db.deleteObjective('o1');

        const { outcome } = await outcomeOf(workflow[gesture]({ userId: 'bilal', invitationId }));

        expect(outcome).toMatchObject({
          type: `objective-invitation.${gesture}.failed`,
          payload: { code: 'INVITATION_NOT_FOUND' },
        });
        expect(invitations).toEqual([]);
        await expect(readers()).resolves.toEqual([]);
        await vi.waitFor(() => expect(workflow.activeInstanceCount).toBe(0));
      },
    );

    it("n'accepte pas sur un objectif supprimé pendant la réponse", async () => {
      const { db, workflow, objectiveService, invited, outcomeOf, readers } = setup();
      const invitationId = await invited();
      const isMainObjective = objectiveService.isMainObjective.bind(objectiveService);
      vi.spyOn(objectiveService, 'isMainObjective').mockImplementation((objectiveId) => {
        db.deleteObjective(objectiveId);
        return isMainObjective(objectiveId);
      });

      const { outcome } = await outcomeOf(workflow.accept({ userId: 'bilal', invitationId }));

      expect(outcome.payload).toMatchObject({ code: 'INVITATION_NOT_FOUND' });
      await expect(readers()).resolves.toEqual([]);
    });

    it("ne touche pas à l'état d'un autre workflow qui a cette clé", async () => {
      const { workflow, workflowStates, seedInvitation, outcomeOf } = setup();
      const assistant = { id: 'i1', value: 'autre', context: {} as InvitationContext };
      await workflowStates.save(assistant);
      await seedInvitation('i1', 'bilal@apex.test');

      await outcomeOf(workflow.accept({ userId: 'bilal', invitationId: 'i1' }));

      await expect(workflowStates.findById('i1')).resolves.toEqual(assistant);
    });
  });

  describe('annuler', () => {
    it("efface l'invitation et l'annonce ; l'ancien id ne sert plus à rien, et inviter de nouveau en donne un autre", async () => {
      const { workflow, invitations, invited, outcomeOf, readers } = setup();
      const invitationId = await invited();
      const cancellation = { userId: 'alice', objectiveId: 'o1', invitationId };

      const { requestId, outcome } = await outcomeOf(workflow.cancel(cancellation));

      expect(outcome).toEqual({
        id: expect.any(String),
        type: 'objective-invitation.cancel.succeeded',
        payload: { requestId, userId: 'alice', invitationId, objectiveId: 'o1' },
      });
      expect(invitations).toEqual([]);
      await vi.waitFor(() => expect(workflow.activeInstanceCount).toBe(0));

      const newId = await invited();
      expect(newId).not.toBe(invitationId);
      const answer = { userId: 'bilal', invitationId };
      for (const late of [workflow.accept(answer), workflow.decline(answer), workflow.cancel(cancellation)]) {
        expect((await outcomeOf(late)).outcome.payload).toMatchObject({ code: 'INVITATION_NOT_FOUND' });
      }
      await expect(readers()).resolves.toEqual([]);
      expect(invitations).toMatchObject([{ id: newId }]);
    });

    it.each(['avec', 'sans'])(
      "depuis un autre objectif, échoue sans toucher à l'invitation (%s instance)",
      async (instance) => {
        const { workflow, invitations, invited, seedInvitation, outcomeOf } = setup();
        if (instance === 'sans') await seedInvitation('i1', 'bilal@apex.test');
        const invitationId = instance === 'sans' ? 'i1' : await invited();

        const { requestId, outcome } = await outcomeOf(
          workflow.cancel({ userId: 'alice', objectiveId: 'o2', invitationId }),
        );

        // L'événement ne dit pas sur quel objectif elle porte.
        expect(outcome).toEqual({
          id: expect.any(String),
          type: 'objective-invitation.cancel.failed',
          payload: {
            requestId,
            userId: 'alice',
            invitationId,
            code: 'INVITATION_NOT_FOUND',
            message: expect.any(String),
          },
        });
        expect(invitations).toHaveLength(1);

        const { outcome: accepted } = await outcomeOf(workflow.accept({ userId: 'bilal', invitationId }));
        expect(accepted.type).toBe('objective-invitation.accept.succeeded');
      },
    );

    it('peut se refaire après une panne', async () => {
      const { workflow, removeInvitation, invitations, invited, outcomeOf } = setup();
      const cancellation = { userId: 'alice', objectiveId: 'o1', invitationId: await invited() };
      vi.spyOn(removeInvitation, 'execute').mockRejectedValueOnce(new Error('base injoignable'));

      expect((await outcomeOf(workflow.cancel(cancellation))).outcome.payload).toMatchObject({
        code: 'UNKNOWN_ERROR',
      });
      expect((await outcomeOf(workflow.cancel(cancellation))).outcome.type).toBe(
        'objective-invitation.cancel.succeeded',
      );
      expect(invitations).toEqual([]);
    });
  });

  describe('deux réponses à la fois', () => {
    it.each([
      ['accept', 'cancel', ['bilal']],
      ['cancel', 'accept', []],
      ['decline', 'cancel', []],
      ['cancel', 'cancel', []],
    ] as const)(
      "%s puis %s, arrivée pendant l'effacement : la première l'emporte",
      async (first, second, expected) => {
        const { workflow, removeInvitation, invitations, invited, outcomeOf, readers } = setup();
        const invitationId = await invited();
        const send = (gesture: 'accept' | 'decline' | 'cancel') =>
          gesture === 'cancel'
            ? workflow.cancel({ userId: 'alice', objectiveId: 'o1', invitationId })
            : workflow[gesture]({ userId: 'bilal', invitationId });
        const remove = removeInvitation.execute.bind(removeInvitation);
        let release: () => void = () => undefined;
        const blocked = new Promise<void>((resolve) => (release = resolve));
        const removing = vi.spyOn(removeInvitation, 'execute').mockImplementation(async (input) => {
          await blocked;
          return remove(input);
        });

        const one = outcomeOf(send(first));
        await vi.waitFor(() => expect(removing).toHaveBeenCalled());
        const two = send(second);
        await two;
        release();

        expect((await one).outcome.type).toBe(`objective-invitation.${first}.succeeded`);
        expect((await outcomeOf(two)).outcome).toMatchObject({
          type: `objective-invitation.${second}.failed`,
          payload: { code: 'INVITATION_NOT_FOUND' },
        });
        expect(removing).toHaveBeenCalledTimes(1);
        expect(invitations).toEqual([]);
        await expect(readers()).resolves.toEqual(expected);
      },
    );

    it.each([
      ['accept', 'decline', ['bilal']],
      ['decline', 'accept', []],
      ['accept', 'accept', ['bilal']],
    ] as const)(
      "%s puis %s : la première l'emporte, chacune a son issue",
      async (first, second, expected) => {
        const { workflow, invited, outcomeOf, readers } = setup();
        const answer = { userId: 'bilal', invitationId: await invited() };

        const [one, two] = await Promise.all([
          outcomeOf(workflow[first](answer)),
          outcomeOf(workflow[second](answer)),
        ]);

        expect(one.outcome.type).toBe(`objective-invitation.${first}.succeeded`);
        expect(two.outcome).toMatchObject({
          type: `objective-invitation.${second}.failed`,
          payload: { requestId: two.requestId, code: 'INVITATION_NOT_FOUND' },
        });
        await expect(readers()).resolves.toEqual(expected);
      },
    );

    it("celle de quelqu'un d'autre ne fait pas perdre celle de l'invité, et chaque issue garde sa personne", async () => {
      const { workflow, invited, outcomeOf } = setup();
      const invitationId = await invited();

      const [alice, bilal] = await Promise.all([
        outcomeOf(workflow.accept({ userId: 'alice', invitationId })),
        outcomeOf(workflow.accept({ userId: 'bilal', invitationId })),
      ]);

      expect(alice.outcome).toMatchObject({
        type: 'objective-invitation.accept.failed',
        payload: { userId: 'alice' },
      });
      expect(bilal.outcome).toMatchObject({
        type: 'objective-invitation.accept.succeeded',
        payload: { userId: 'bilal' },
      });
    });
  });

  describe('après une panne', () => {
    it("garde l'invitation quand la collaboration n'a pas pu s'enregistrer, et laisse refuser", async () => {
      const { workflow, authorization, invitations, invited, outcomeOf, readers } = setup();
      const answer = { userId: 'bilal', invitationId: await invited() };
      vi.spyOn(authorization, 'writeRelationship').mockRejectedValueOnce(new Error('OpenFGA injoignable'));

      const { outcome } = await outcomeOf(workflow.accept(answer));

      expect(outcome.payload).toMatchObject({ code: 'UNKNOWN_ERROR', message: 'OpenFGA injoignable' });
      expect(invitations).toHaveLength(1);
      expect((await outcomeOf(workflow.decline(answer))).outcome.type).toBe(
        'objective-invitation.decline.succeeded',
      );
      await expect(readers()).resolves.toEqual([]);
    });

    it("se termine en acceptant de nouveau, quand l'invitation n'a pas pu s'effacer", async () => {
      const { workflow, removeInvitation, invitations, invited, outcomeOf, readers } = setup();
      const answer = { userId: 'bilal', invitationId: await invited() };
      vi.spyOn(removeInvitation, 'execute').mockRejectedValueOnce(new Error('base injoignable'));

      expect((await outcomeOf(workflow.accept(answer))).outcome.payload).toMatchObject({
        code: 'UNKNOWN_ERROR',
      });
      expect((await outcomeOf(workflow.accept(answer))).outcome.type).toBe(
        'objective-invitation.accept.succeeded',
      );

      expect(invitations).toEqual([]);
      await expect(readers()).resolves.toEqual(['bilal']);
    });

    it.each(['decline', 'cancel'] as const)(
      "%s : échoue quand l'invité est déjà devenu collaborateur, et efface l'invitation restée",
      async (gesture) => {
        const { workflow, removeInvitation, invitations, invited, outcomeOf, readers } = setup();
        const answer = { userId: 'bilal', invitationId: await invited() };
        vi.spyOn(removeInvitation, 'execute').mockRejectedValueOnce(new Error('base injoignable'));
        await outcomeOf(workflow.accept(answer));

        const { outcome } = await outcomeOf(
          gesture === 'cancel'
            ? workflow.cancel({ ...answer, userId: 'alice', objectiveId: 'o1' })
            : workflow.decline(answer),
        );

        expect(outcome).toMatchObject({
          type: `objective-invitation.${gesture}.failed`,
          payload: { code: 'INVITATION_NOT_FOUND' },
        });
        expect(invitations).toEqual([]);
        await expect(readers()).resolves.toEqual(['bilal']);
      },
    );
  });

  describe("l'attente", () => {
    it('quitte la mémoire au repos, et reprend à la réponse', async () => {
      const { workflow, invited, outcomeOf } = setup();
      const invitationId = await invited();
      await workflow.idle();

      await expect(workflow.evictIdle(LATER)).resolves.toHaveLength(1);
      expect(workflow.activeInstanceCount).toBe(0);

      const { outcome } = await outcomeOf(workflow.accept({ userId: 'bilal', invitationId }));
      expect(outcome.type).toBe('objective-invitation.accept.succeeded');
    });

    it('survit à un redémarrage du serveur', async () => {
      const { workflow, startServer, invited, outcomeOf, readers } = setup();
      const invitationId = await invited();
      await workflow.shutdown();

      const { outcome } = await outcomeOf(startServer().accept({ userId: 'bilal', invitationId }));

      expect(outcome.type).toBe('objective-invitation.accept.succeeded');
      await expect(readers()).resolves.toEqual(['bilal']);
    });

    it.each(['accept', 'decline'] as const)(
      '%s : une invitation sans état stocké se retrouve dans la table',
      async (gesture) => {
        const { workflow, invitations, seedInvitation, outcomeOf } = setup();
        await seedInvitation('i1', 'bilal@apex.test');

        const { outcome } = await outcomeOf(workflow[gesture]({ userId: 'bilal', invitationId: 'i1' }));

        expect(outcome).toMatchObject({
          type: `objective-invitation.${gesture}.succeeded`,
          payload: { invitationId: 'i1', objectiveId: 'o1' },
        });
        expect(invitations).toEqual([]);
      },
    );

    it('un état stocké qui ne se relit plus se rebâtit depuis la table', async () => {
      const { workflow, workflowStates, startServer, invited, outcomeOf } = setup();
      const invitationId = await invited();
      await workflow.shutdown();
      const key = `objective-invitation:${invitationId}`;
      const stored = await workflowStates.findById(key);
      if (!stored) throw new Error('état non stocké');
      const persistedSnapshot = { ...(stored.persistedSnapshot as object), value: 'ancienne étape' };
      await workflowStates.save({ ...stored, persistedSnapshot });
      vi.spyOn(console, 'error').mockImplementation(() => undefined);

      const { outcome } = await outcomeOf(startServer().accept({ userId: 'bilal', invitationId }));

      expect(outcome.type).toBe('objective-invitation.accept.succeeded');
    });

    it("la table fait foi : une invitation effacée ailleurs ne s'accepte plus, même si l'instance attend", async () => {
      const { workflow, removeInvitation, invited, outcomeOf, readers } = setup();
      const invitationId = await invited();
      await removeInvitation.execute({ invitationId });

      const { outcome } = await outcomeOf(workflow.accept({ userId: 'bilal', invitationId }));

      expect(outcome.payload).toMatchObject({ code: 'INVITATION_NOT_FOUND' });
      await expect(readers()).resolves.toEqual([]);
      await vi.waitFor(() => expect(workflow.activeInstanceCount).toBe(0));
    });
  });
});

import { InMemoryAuthorization } from '@org/authorization';
import { SequentialIdGenerator } from '@org/chore/testing';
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
import { InvitationService } from '../invitation/invitation.service';
import { ObjectiveService } from '../objective/objective.service';
import { UserService } from '../user/user.service';
import type { AcceptanceContext } from './accept-objective-invitation.machine';
import { AcceptObjectiveInvitationWorkflow } from './accept-objective-invitation.workflow';

describe('AcceptObjectiveInvitationWorkflow', () => {
  const setup = async () => {
    const { db, isMainObjectiveQuery } = createInMemoryObjectiveInfrastructure();
    const addInvitation = new InMemoryAddInvitationCommand();
    const { invitations } = addInvitation;
    const removeInvitation = new InMemoryRemoveInvitationCommand(invitations);
    const accounts = [
      { id: 'alice', email: 'alice@apex.test' },
      { id: 'bilal', email: 'Bilal@apex.test' },
    ];
    const authorization = new InMemoryAuthorization();
    const invitationService = new InvitationService(
      addInvitation,
      new InMemoryGetInvitationQuery(invitations),
      removeInvitation,
    );
    const events: BusEvent[] = [];
    const workflow = new AcceptObjectiveInvitationWorkflow({
      invitationService,
      userService: new UserService(new InMemoryGetUserByEmailQuery(() => accounts)),
      objectiveService: new ObjectiveService(isMainObjectiveQuery),
      collaborationService: new CollaborationService(authorization),
      idGenerator: new SequentialIdGenerator('id'),
      workflowStates: new InMemoryWorkflowStateStore<AcceptanceContext>(),
      eventPublisher: { publish: async (event) => void events.push(event) },
    });
    seedObjective(db, { id: 'o1', ownerId: 'alice' });

    const seedInvitation = (id: string, recipient: string, resource: { type: string; id: string }) =>
      addInvitation.execute(new Invitation(id, recipient, resource, 'read'));
    await seedInvitation('i1', 'bilal@apex.test', { type: 'objective', id: 'o1' });

    /** Demander, et rendre l'événement qui donne l'issue de cette demande. */
    const acceptAndWait = async (userId = 'bilal', invitationId = 'i1') => {
      const result = await workflow.request({ userId, invitationId });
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
    const readersOf = (id: string) =>
      authorization.listUsers({ relation: 'reader', resource: { type: 'objective', id } });

    return {
      authorization,
      invitationService,
      invitations,
      removeInvitation,
      events,
      workflow,
      seedInvitation,
      acceptAndWait,
      readersOf,
    };
  };

  it("fait de l'invité un collaborateur en lecture, efface l'invitation, et l'annonce", async () => {
    const { invitations, acceptAndWait, readersOf } = await setup();

    const { requestId, outcome } = await acceptAndWait();

    await expect(readersOf('o1')).resolves.toEqual(['bilal']);
    expect(invitations).toEqual([]);
    expect(outcome).toEqual({
      id: expect.any(String),
      type: 'objective-invitation-acceptance.succeeded',
      payload: { requestId, userId: 'bilal', invitationId: 'i1', objectiveId: 'o1' },
    });
  });

  it("rend l'id de la demande sans attendre son issue", async () => {
    const { workflow, invitationService, events } = await setup();
    vi.spyOn(invitationService, 'findInvitation').mockReturnValue(new Promise(() => undefined));

    await expect(workflow.request({ userId: 'bilal', invitationId: 'i1' })).resolves.toEqual({
      success: true,
      data: { requestId: expect.any(String) },
    });
    expect(events).toEqual([]);
  });

  it.each([
    ["une invitation qui n'existe pas", 'bilal', 'inconnue'],
    ["une invitation adressée à quelqu'un d'autre", 'alice', 'i1'],
    ['une invitation adressée à une adresse sans compte', 'bilal', 'sans-compte'],
    ["une invitation dont l'objectif a été supprimé", 'bilal', 'objectif-supprime'],
    ['une invitation qui ne porte pas sur un objectif', 'bilal', 'document'],
  ])('annonce INVITATION_NOT_FOUND pour %s, sans rien changer', async (_, userId, invitationId) => {
    const { invitations, seedInvitation, acceptAndWait, authorization } = await setup();
    await seedInvitation('sans-compte', 'carole@apex.test', { type: 'objective', id: 'o1' });
    await seedInvitation('objectif-supprime', 'bilal@apex.test', { type: 'objective', id: 'supprime' });
    await seedInvitation('document', 'bilal@apex.test', { type: 'document', id: 'o1' });
    const write = vi.spyOn(authorization, 'writeRelationship');

    const { requestId, outcome } = await acceptAndWait(userId, invitationId);

    expect(outcome).toEqual({
      id: expect.any(String),
      type: 'objective-invitation-acceptance.failed',
      payload: {
        requestId,
        userId,
        invitationId,
        code: 'INVITATION_NOT_FOUND',
        message: expect.any(String),
      },
    });
    expect(write).not.toHaveBeenCalled();
    expect(invitations).toHaveLength(4);
  });

  it("garde l'invitation quand la collaboration n'a pas pu s'enregistrer", async () => {
    const { authorization, invitations, acceptAndWait } = await setup();
    vi.spyOn(authorization, 'writeRelationship').mockRejectedValueOnce(new Error('OpenFGA injoignable'));

    const { outcome } = await acceptAndWait();

    expect(outcome.payload).toMatchObject({ code: 'UNKNOWN_ERROR', message: 'OpenFGA injoignable' });
    expect(invitations).toHaveLength(1);
  });

  it("se termine en acceptant de nouveau, quand l'invitation n'a pas pu s'effacer", async () => {
    const { removeInvitation, invitations, acceptAndWait, readersOf } = await setup();
    vi.spyOn(removeInvitation, 'execute').mockRejectedValueOnce(new Error('base injoignable'));

    expect((await acceptAndWait()).outcome.payload).toMatchObject({ code: 'UNKNOWN_ERROR' });
    expect((await acceptAndWait()).outcome.type).toBe('objective-invitation-acceptance.succeeded');

    expect(invitations).toEqual([]);
    await expect(readersOf('o1')).resolves.toEqual(['bilal']);
  });

  it('quitte la mémoire une fois finie', async () => {
    const { workflow, acceptAndWait } = await setup();

    await acceptAndWait();

    await vi.waitFor(() => expect(workflow.activeInstanceCount).toBe(0));
  });
});

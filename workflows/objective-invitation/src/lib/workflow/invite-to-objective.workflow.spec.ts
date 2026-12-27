import { SequentialIdGenerator } from '@org/chore/testing';
import type { BusEvent } from '@org/event-bus';
import {
  InMemoryAddInvitationCommand,
  InMemoryGetInvitationQuery,
  InMemoryRemoveInvitationCommand,
} from '@org/invitation/testing';
import { createInMemoryObjectiveInfrastructure, seedObjective } from '@org/objective/testing';
import { InMemoryGetUserByEmailQuery } from '@org/user/testing';
import { InMemoryWorkflowStateStore } from '@org/workflow-runtime';
import { InvitationService } from '../invitation/invitation.service';
import { ObjectiveService } from '../objective/objective.service';
import { UserService } from '../user/user.service';
import { InviteToObjectiveWorkflow } from './invite-to-objective.workflow';
import type { InvitationContext } from './machine';

describe('InviteToObjectiveWorkflow', () => {
  const setup = () => {
    const { db, isMainObjectiveQuery } = createInMemoryObjectiveInfrastructure();
    const addInvitation = new InMemoryAddInvitationCommand();
    const accounts = [
      { id: 'alice', email: 'alice@apex.test' },
      { id: 'bilal', email: 'bilal@apex.test' },
    ];
    const workflowStates = new InMemoryWorkflowStateStore<InvitationContext>();
    const objectiveService = new ObjectiveService(isMainObjectiveQuery);
    const events: BusEvent[] = [];
    const workflow = new InviteToObjectiveWorkflow({
      objectiveService,
      userService: new UserService(new InMemoryGetUserByEmailQuery(() => accounts)),
      invitationService: new InvitationService(
        addInvitation,
        new InMemoryGetInvitationQuery(addInvitation.invitations),
        new InMemoryRemoveInvitationCommand(addInvitation.invitations),
      ),
      idGenerator: new SequentialIdGenerator('id'),
      workflowStates,
      eventPublisher: { publish: async (event) => void events.push(event) },
    });
    seedObjective(db, { id: 'o1', ownerId: 'alice' });
    seedObjective(db, { id: 'etape', ownerId: 'alice', parentId: 'o1' });

    /** Demander, et rendre l'événement qui donne l'issue de cette demande. */
    const inviteAndWait = async (recipient: string, objectiveId = 'o1') => {
      const result = await workflow.request({
        userId: 'alice',
        objectiveId,
        recipient,
        right: 'read',
      });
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

    return { db, objectiveService, addInvitation, workflowStates, events, workflow, inviteAndWait };
  };

  it("invite sur l'objectif et annonce l'invitation faite", async () => {
    const { addInvitation, inviteAndWait } = setup();

    const { requestId, outcome } = await inviteAndWait('bilal@apex.test');

    expect(addInvitation.invitations).toMatchObject([
      { recipient: 'bilal@apex.test', resource: { type: 'objective', id: 'o1' }, right: 'read' },
    ]);
    expect(outcome).toEqual({
      id: expect.any(String),
      type: 'objective-invitation.succeeded',
      payload: {
        requestId,
        userId: 'alice',
        objectiveId: 'o1',
        invitationId: addInvitation.invitations[0].id,
      },
    });
  });

  it("invite aussi une adresse qui n'a pas de compte", async () => {
    const { addInvitation, inviteAndWait } = setup();

    const { outcome } = await inviteAndWait('sans-compte@apex.test');

    expect(outcome.type).toBe('objective-invitation.succeeded');
    expect(addInvitation.invitations).toMatchObject([{ recipient: 'sans-compte@apex.test' }]);
  });

  it("rend l'id de la demande sans attendre son issue", async () => {
    const { workflow, objectiveService, addInvitation, events } = setup();
    vi.spyOn(objectiveService, 'isMainObjective').mockReturnValue(new Promise(() => undefined));

    await expect(
      workflow.request({
        userId: 'alice',
        objectiveId: 'o1',
        recipient: 'bilal@apex.test',
        right: 'read',
      }),
    ).resolves.toEqual({ success: true, data: { requestId: expect.any(String) } });

    expect(addInvitation.invitations).toEqual([]);
    expect(events).toEqual([]);
  });

  it.each([
    ['sa propre adresse', 'alice@apex.test', 'o1', 'CANNOT_INVITE_YOURSELF'],
    ['sa propre adresse, écrite autrement', ' Alice@Apex.test', 'o1', 'CANNOT_INVITE_YOURSELF'],
    ['une adresse déjà invitée', 'carole@apex.test', 'o1', 'ALREADY_INVITED'],
    ["un objectif qui n'existe plus", 'bilal@apex.test', 'supprime', 'OBJECTIVE_NOT_FOUND'],
    ['une étape', 'bilal@apex.test', 'etape', 'OBJECTIVE_NOT_FOUND'],
  ])("annonce l'échec pour %s", async (_, recipient, objectiveId, code) => {
    const { addInvitation, inviteAndWait } = setup();
    await inviteAndWait('carole@apex.test');

    const { requestId, outcome } = await inviteAndWait(recipient, objectiveId);

    expect(outcome).toEqual({
      id: expect.any(String),
      type: 'objective-invitation.failed',
      payload: { requestId, userId: 'alice', objectiveId, code, message: expect.any(String) },
    });
    expect(addInvitation.invitations).toHaveLength(1);
  });

  it('annonce UNKNOWN_ERROR pour une panne', async () => {
    const { addInvitation, inviteAndWait } = setup();
    vi.spyOn(addInvitation, 'execute').mockRejectedValue(new Error('base injoignable'));

    const { outcome } = await inviteAndWait('bilal@apex.test');

    expect(outcome.payload).toMatchObject({ code: 'UNKNOWN_ERROR', message: 'base injoignable' });
  });

  it('quitte la mémoire une fois finie', async () => {
    const { workflow, inviteAndWait } = setup();

    await inviteAndWait('bilal@apex.test');

    await vi.waitFor(() => expect(workflow.activeInstanceCount).toBe(0));
  });
});

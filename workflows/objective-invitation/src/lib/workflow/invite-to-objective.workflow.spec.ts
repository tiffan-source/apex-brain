import { SequentialIdGenerator } from '@org/chore/testing';
import type { BusEvent } from '@org/event-bus';
import { InviteUsecase } from '@org/invitation';
import { InMemoryInvitationRepository } from '@org/invitation/testing';
import { createInMemoryObjectiveInfrastructure, seedObjective } from '@org/objective/testing';
import { InMemoryWorkflowStateStore } from '@org/workflow-runtime';
import { InvitationService } from '../invitation/invitation.service';
import { ObjectiveService } from '../objective/objective.service';
import { InviteToObjectiveWorkflow } from './invite-to-objective.workflow';
import type { InvitationContext } from './machine';

describe('InviteToObjectiveWorkflow', () => {
  const setup = () => {
    const { db, isMainObjectiveQuery } = createInMemoryObjectiveInfrastructure();
    const repository = new InMemoryInvitationRepository();
    const workflowStates = new InMemoryWorkflowStateStore<InvitationContext>();
    const objectiveService = new ObjectiveService(isMainObjectiveQuery);
    const events: BusEvent[] = [];
    const workflow = new InviteToObjectiveWorkflow({
      objectiveService,
      invitationService: new InvitationService(new InviteUsecase(repository)),
      idGenerator: new SequentialIdGenerator('id'),
      workflowStates,
      eventPublisher: { publish: async (event) => void events.push(event) },
    });
    seedObjective(db, { id: 'o1', ownerId: 'alice' });
    seedObjective(db, { id: 'etape', ownerId: 'alice', parentId: 'o1' });
    seedObjective(db, { id: 'autrui', ownerId: 'mallory' });

    /** Demander, et rendre l'événement qui donne l'issue de cette demande. */
    const inviteAndWait = async (recipient: string, objectiveId = 'o1') => {
      const result = await workflow.request({
        userId: 'alice',
        inviter: 'alice@apex.test',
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

    return { db, objectiveService, repository, workflowStates, events, workflow, inviteAndWait };
  };

  it("invite sur l'objectif et annonce l'invitation faite", async () => {
    const { repository, inviteAndWait } = setup();

    const { requestId, outcome } = await inviteAndWait('bilal@apex.test');

    expect(repository.invitations).toMatchObject([
      { recipient: 'bilal@apex.test', resource: { type: 'objective', id: 'o1' }, right: 'read' },
    ]);
    expect(outcome).toEqual({
      id: expect.any(String),
      type: 'objective-invitation.succeeded',
      payload: {
        requestId,
        userId: 'alice',
        objectiveId: 'o1',
        invitationId: repository.invitations[0].id,
      },
    });
  });

  it("rend l'id de la demande sans attendre son issue", async () => {
    const { workflow, objectiveService, repository, events } = setup();
    vi.spyOn(objectiveService, 'isMainObjective').mockReturnValue(new Promise(() => undefined));

    await expect(
      workflow.request({
        userId: 'alice',
        inviter: 'alice@apex.test',
        objectiveId: 'o1',
        recipient: 'bilal@apex.test',
        right: 'read',
      }),
    ).resolves.toEqual({ success: true, data: { requestId: expect.any(String) } });

    expect(repository.invitations).toEqual([]);
    expect(events).toEqual([]);
  });

  it.each([
    ['sa propre adresse', 'alice@apex.test', 'o1', 'CANNOT_INVITE_YOURSELF'],
    ['une adresse déjà invitée', 'carole@apex.test', 'o1', 'ALREADY_INVITED'],
    ["un objectif qui n'existe plus", 'bilal@apex.test', 'supprime', 'OBJECTIVE_NOT_FOUND'],
    ['une étape', 'bilal@apex.test', 'etape', 'OBJECTIVE_NOT_FOUND'],
    ["l'objectif d'une autre personne", 'bilal@apex.test', 'autrui', 'OBJECTIVE_NOT_FOUND'],
  ])("annonce l'échec pour %s", async (_, recipient, objectiveId, code) => {
    const { repository, inviteAndWait } = setup();
    await inviteAndWait('carole@apex.test');

    const { requestId, outcome } = await inviteAndWait(recipient, objectiveId);

    expect(outcome).toEqual({
      id: expect.any(String),
      type: 'objective-invitation.failed',
      payload: { requestId, userId: 'alice', objectiveId, code, message: expect.any(String) },
    });
    expect(repository.invitations).toHaveLength(1);
  });

  it('annonce UNKNOWN_ERROR pour une panne', async () => {
    const { repository, inviteAndWait } = setup();
    vi.spyOn(repository, 'insert').mockRejectedValue(new Error('base injoignable'));

    const { outcome } = await inviteAndWait('bilal@apex.test');

    expect(outcome.payload).toMatchObject({ code: 'UNKNOWN_ERROR', message: 'base injoignable' });
  });

  it('quitte la mémoire une fois finie', async () => {
    const { workflow, inviteAndWait } = setup();

    await inviteAndWait('bilal@apex.test');

    await vi.waitFor(() => expect(workflow.activeInstanceCount).toBe(0));
  });
});

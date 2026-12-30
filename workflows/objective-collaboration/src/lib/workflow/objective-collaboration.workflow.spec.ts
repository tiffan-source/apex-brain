import { InMemoryAuthorization } from '@org/authorization';
import { SequentialIdGenerator } from '@org/chore/testing';
import type { BusEvent } from '@org/event-bus';
import { InMemoryWorkflowStateStore } from '@org/workflow-runtime';
import { CollaborationService } from '../collaboration/collaboration.service';
import type { CollaborationContext } from './machine';
import { ObjectiveCollaborationWorkflow } from './objective-collaboration.workflow';

const TOURNOI = { type: 'objective', id: 'tournoi' };
const VOYAGE = { type: 'objective', id: 'voyage' };

describe('ObjectiveCollaborationWorkflow', () => {
  /** Alice possède le tournoi ; Bilal et Carole y collaborent, et Bilal collabore aussi au voyage. */
  const setup = () => {
    const authorization = new InMemoryAuthorization();
    authorization.grant({ userId: 'alice', relation: 'owner', resource: TOURNOI });
    authorization.grant({ userId: 'bilal', relation: 'reader', resource: TOURNOI });
    authorization.grant({ userId: 'carole', relation: 'reader', resource: TOURNOI });
    authorization.grant({ userId: 'bilal', relation: 'reader', resource: VOYAGE });

    const events: BusEvent[] = [];
    const workflow = new ObjectiveCollaborationWorkflow({
      collaborationService: new CollaborationService(authorization),
      idGenerator: new SequentialIdGenerator('id'),
      workflowStates: new InMemoryWorkflowStateStore<CollaborationContext>(),
      eventPublisher: { publish: async (event) => void events.push(event) },
    });

    /** Alice retire cette personne du tournoi : la demande, et l'événement, le seul, qui en donne l'issue. */
    const remove = async (collaboratorId: string) => {
      const result = await workflow.remove({ userId: 'alice', objectiveId: 'tournoi', collaboratorId });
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
    const readers = (resource = TOURNOI) => authorization.listUsers({ relation: 'reader', resource });

    return { authorization, events, workflow, remove, readers };
  };

  describe('retirer', () => {
    it("met fin à cette collaboration, à aucune autre, et l'annonce", async () => {
      const { workflow, remove, readers } = setup();

      const { requestId, outcome } = await remove('bilal');

      expect(outcome).toEqual({
        id: expect.any(String),
        type: 'objective-collaboration.remove.succeeded',
        payload: { requestId, userId: 'alice', objectiveId: 'tournoi', collaboratorId: 'bilal' },
      });
      await expect(readers()).resolves.toEqual(['carole']);
      await expect(readers(VOYAGE)).resolves.toEqual(['bilal']);
      await vi.waitFor(() => expect(workflow.activeInstanceCount).toBe(0));
    });

    it("rend l'id de la demande sans attendre son issue", async () => {
      const { authorization, events, workflow, readers } = setup();
      vi.spyOn(authorization, 'check').mockReturnValue(new Promise(() => undefined));

      await expect(
        workflow.remove({ userId: 'alice', objectiveId: 'tournoi', collaboratorId: 'bilal' }),
      ).resolves.toEqual({ success: true, data: { requestId: expect.any(String) } });

      expect(events).toEqual([]);
      await expect(readers()).resolves.toEqual(['bilal', 'carole']);
    });

    it.each([
      ['une personne étrangère', 'david'],
      ['le propriétaire', 'alice'],
      ['un collaborateur déjà retiré', 'emma'],
    ])('annonce COLLABORATOR_NOT_FOUND pour %s, et rien ne change', async (_, collaboratorId) => {
      const { authorization, workflow, remove, readers } = setup();
      authorization.grant({ userId: 'emma', relation: 'reader', resource: TOURNOI });
      await remove('emma');

      const { requestId, outcome } = await remove(collaboratorId);

      expect(outcome).toEqual({
        id: expect.any(String),
        type: 'objective-collaboration.remove.failed',
        payload: {
          requestId,
          userId: 'alice',
          objectiveId: 'tournoi',
          collaboratorId,
          code: 'COLLABORATOR_NOT_FOUND',
          message: expect.any(String),
        },
      });
      await expect(readers()).resolves.toEqual(['bilal', 'carole']);
      await expect(authorization.listUsers({ relation: 'owner', resource: TOURNOI })).resolves.toEqual([
        'alice',
      ]);
      await vi.waitFor(() => expect(workflow.activeInstanceCount).toBe(0));
    });

    it.each(['check', 'deleteRelationship'] as const)(
      "annonce UNKNOWN_ERROR si l'autorisation ne répond pas (%s) : la collaboration reste, et on peut recommencer",
      async (step) => {
        const { authorization, remove, readers } = setup();
        vi.spyOn(authorization, step).mockRejectedValueOnce(new Error('OpenFGA injoignable'));

        const { outcome } = await remove('bilal');

        expect(outcome).toMatchObject({
          type: 'objective-collaboration.remove.failed',
          payload: { code: 'UNKNOWN_ERROR', message: 'OpenFGA injoignable' },
        });
        await expect(readers()).resolves.toEqual(['bilal', 'carole']);

        expect((await remove('bilal')).outcome.type).toBe('objective-collaboration.remove.succeeded');
        await expect(readers()).resolves.toEqual(['carole']);
      },
    );

    it('donne à chacune de deux demandes simultanées sa propre issue', async () => {
      const { remove, readers } = setup();

      const [bilal, david] = await Promise.all([remove('bilal'), remove('david')]);

      expect(bilal.outcome).toMatchObject({
        type: 'objective-collaboration.remove.succeeded',
        payload: { requestId: bilal.requestId, collaboratorId: 'bilal' },
      });
      expect(david.outcome).toMatchObject({
        type: 'objective-collaboration.remove.failed',
        payload: { requestId: david.requestId, collaboratorId: 'david' },
      });
      await expect(readers()).resolves.toEqual(['carole']);
    });
  });
});

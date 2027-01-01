import { InMemoryAuthorization } from '@org/authorization';
import type { Result } from '@org/chore';
import { SequentialIdGenerator } from '@org/chore/testing';
import type { BusEvent } from '@org/event-bus';
import { InMemoryWorkflowStateStore } from '@org/workflow-runtime';
import { CollaborationService } from '../collaboration/collaboration.service';
import type { CollaboratorRight } from './actors.protocols';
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

    /** La demande, et l'événement, le seul, qui en donne l'issue. */
    const outcomeOf = async (taken: Promise<Result<{ requestId: string }>>) => {
      const result = await taken;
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
    /** Alice retire cette personne du tournoi. */
    const remove = (collaboratorId: string) =>
      outcomeOf(workflow.remove({ userId: 'alice', objectiveId: 'tournoi', collaboratorId }));
    /** Cette personne quitte le tournoi. */
    const leave = (userId: string) => outcomeOf(workflow.leave({ userId, objectiveId: 'tournoi' }));
    /** Alice change le droit de cette personne sur le tournoi. */
    const changeRight = (collaboratorId: string, right: CollaboratorRight) =>
      outcomeOf(workflow.changeRight({ userId: 'alice', objectiveId: 'tournoi', collaboratorId, right }));
    const readers = (resource = TOURNOI) => authorization.listUsers({ relation: 'reader', resource });
    const writers = (resource = TOURNOI) => authorization.listUsers({ relation: 'writer', resource });

    return { authorization, events, workflow, remove, leave, changeRight, readers, writers };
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

    it.each(['check', 'deleteRelationships'] as const)(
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

  describe('quitter', () => {
    it("met fin à sa propre collaboration, à aucune autre, et l'annonce", async () => {
      const { workflow, leave, readers } = setup();

      const { requestId, outcome } = await leave('bilal');

      expect(outcome).toEqual({
        id: expect.any(String),
        type: 'objective-collaboration.leave.succeeded',
        payload: { requestId, userId: 'bilal', objectiveId: 'tournoi' },
      });
      await expect(readers()).resolves.toEqual(['carole']);
      await expect(readers(VOYAGE)).resolves.toEqual(['bilal']);
      await vi.waitFor(() => expect(workflow.activeInstanceCount).toBe(0));
    });

    it.each([
      ['sans autre droit', false],
      ['même avec un droit de lecture en plus', true],
    ])(
      'refuse au propriétaire de partir (OWNER_CANNOT_LEAVE), %s, et rien ne change',
      async (_, alsoReads) => {
        const { authorization, workflow, leave } = setup();
        if (alsoReads) authorization.grant({ userId: 'alice', relation: 'reader', resource: TOURNOI });
        const relations = () =>
          Promise.all(
            ['owner', 'reader'].map((relation) => authorization.listUsers({ relation, resource: TOURNOI })),
          );
        const before = await relations();

        const { requestId, outcome } = await leave('alice');

        expect(outcome).toEqual({
          id: expect.any(String),
          type: 'objective-collaboration.leave.failed',
          payload: {
            requestId,
            userId: 'alice',
            objectiveId: 'tournoi',
            code: 'OWNER_CANNOT_LEAVE',
            message: expect.any(String),
          },
        });
        await expect(relations()).resolves.toEqual(before);
        await vi.waitFor(() => expect(workflow.activeInstanceCount).toBe(0));
      },
    );

    it("annonce COLLABORATOR_NOT_FOUND à qui a déjà quitté, et rien d'autre ne change", async () => {
      const { leave, readers } = setup();
      await leave('bilal');

      const { outcome } = await leave('bilal');

      expect(outcome).toMatchObject({
        type: 'objective-collaboration.leave.failed',
        payload: { userId: 'bilal', code: 'COLLABORATOR_NOT_FOUND' },
      });
      await expect(readers()).resolves.toEqual(['carole']);
    });

    it.each(['check', 'deleteRelationships'] as const)(
      "annonce UNKNOWN_ERROR si l'autorisation ne répond pas (%s) : la collaboration reste, et on peut recommencer",
      async (step) => {
        const { authorization, leave, readers } = setup();
        vi.spyOn(authorization, step).mockRejectedValueOnce(new Error('OpenFGA injoignable'));

        const { outcome } = await leave('bilal');

        expect(outcome).toMatchObject({
          type: 'objective-collaboration.leave.failed',
          payload: { code: 'UNKNOWN_ERROR', message: 'OpenFGA injoignable' },
        });
        await expect(readers()).resolves.toEqual(['bilal', 'carole']);

        expect((await leave('bilal')).outcome.type).toBe('objective-collaboration.leave.succeeded');
        await expect(readers()).resolves.toEqual(['carole']);
      },
    );

    it("annonce chaque geste sous son nom quand Bilal quitte pendant qu'Alice retire Carole", async () => {
      const { remove, leave, readers } = setup();

      const [removal, departure] = await Promise.all([remove('carole'), leave('bilal')]);

      expect(removal.outcome).toMatchObject({
        type: 'objective-collaboration.remove.succeeded',
        payload: { requestId: removal.requestId, collaboratorId: 'carole' },
      });
      expect(departure.outcome).toMatchObject({
        type: 'objective-collaboration.leave.succeeded',
        payload: { requestId: departure.requestId, userId: 'bilal' },
      });
      await expect(readers()).resolves.toEqual([]);
    });
  });

  describe('changer le droit', () => {
    it("donne l'écriture à la place de la lecture, à cette personne et sur cet objectif seulement, et l'annonce", async () => {
      const { workflow, changeRight, readers, writers } = setup();

      const { requestId, outcome } = await changeRight('bilal', 'write');

      expect(outcome).toEqual({
        id: expect.any(String),
        type: 'objective-collaboration.change-right.succeeded',
        payload: {
          requestId,
          userId: 'alice',
          objectiveId: 'tournoi',
          collaboratorId: 'bilal',
          right: 'write',
        },
      });
      await expect(writers()).resolves.toEqual(['bilal']);
      await expect(readers()).resolves.toEqual(['carole']);
      await expect(readers(VOYAGE)).resolves.toEqual(['bilal']);
      await expect(writers(VOYAGE)).resolves.toEqual([]);
      await vi.waitFor(() => expect(workflow.activeInstanceCount).toBe(0));
    });

    it("redonne la lecture à la place de l'écriture, puis retirer ne laisse aucun droit", async () => {
      const { remove, changeRight, readers, writers } = setup();
      await changeRight('bilal', 'write');

      await changeRight('bilal', 'read');
      await expect(writers()).resolves.toEqual([]);
      await expect(readers()).resolves.toEqual(['carole', 'bilal']);

      await changeRight('bilal', 'write');
      expect((await remove('bilal')).outcome.type).toBe('objective-collaboration.remove.succeeded');
      await expect(writers()).resolves.toEqual([]);
      await expect(readers()).resolves.toEqual(['carole']);
    });

    it.each(['read', 'write'] as const)(
      'réussit sans rien changer si le droit est déjà là (%s)',
      async (right) => {
        const { changeRight, readers, writers } = setup();
        await changeRight('bilal', right);
        const before = [await readers(), await writers()];

        const { outcome } = await changeRight('bilal', right);

        expect(outcome.type).toBe('objective-collaboration.change-right.succeeded');
        expect([await readers(), await writers()]).toEqual(before);
      },
    );

    it.each(['read', 'write'] as const)(
      'ne laisse que le droit demandé à qui aurait les deux (%s)',
      async (right) => {
        const { authorization, changeRight, readers, writers } = setup();
        authorization.grant({ userId: 'bilal', relation: 'writer', resource: TOURNOI });

        await changeRight('bilal', right);

        expect((await readers()).includes('bilal')).toBe(right === 'read');
        expect((await writers()).includes('bilal')).toBe(right === 'write');
      },
    );

    it.each([
      ['une personne étrangère', 'david', 'read'],
      ['une personne étrangère', 'david', 'write'],
      ['le propriétaire', 'alice', 'read'],
      ['un collaborateur retiré', 'carole', 'write'],
    ] as const)(
      "annonce COLLABORATOR_NOT_FOUND pour %s (%s, %s), qui n'obtient aucun droit",
      async (_, collaboratorId, right) => {
        const { remove, changeRight, readers, writers } = setup();
        await remove('carole');

        const { requestId, outcome } = await changeRight(collaboratorId, right);

        expect(outcome).toMatchObject({
          type: 'objective-collaboration.change-right.failed',
          payload: { requestId, collaboratorId, right, code: 'COLLABORATOR_NOT_FOUND' },
        });
        await expect(readers()).resolves.toEqual(['bilal']);
        await expect(writers()).resolves.toEqual([]);
      },
    );

    it('ne rend aucun droit à une personne retirée pendant que son droit change', async () => {
      const { authorization, remove, changeRight, readers, writers } = setup();
      const replace = authorization.replaceRelationship.bind(authorization);
      vi.spyOn(authorization, 'replaceRelationship').mockImplementationOnce(async (...asked) => {
        await remove('bilal');
        return replace(...asked);
      });

      const { outcome } = await changeRight('bilal', 'write');

      expect(outcome).toMatchObject({ payload: { code: 'COLLABORATOR_NOT_FOUND' } });
      await expect(readers()).resolves.toEqual(['carole']);
      await expect(writers()).resolves.toEqual([]);
    });

    it("n'annonce pas l'absence d'un collaborateur dont le droit change dans l'autre sens au même moment", async () => {
      const { authorization, changeRight, readers, writers } = setup();
      const check = authorization.check.bind(authorization);
      // Bilal lit : il n'y a rien à remplacer. Avant qu'on le vérifie, un autre changement lui donne l'écriture.
      vi.spyOn(authorization, 'check').mockImplementationOnce(async (asked) => {
        await changeRight('bilal', 'write');
        return check(asked);
      });

      const { outcome } = await changeRight('bilal', 'read');

      expect(outcome.type).toBe('objective-collaboration.change-right.succeeded');
      await expect(readers()).resolves.toContain('bilal');
      await expect(writers()).resolves.toEqual([]);
    });

    it("annonce UNKNOWN_ERROR si l'autorisation ne répond pas : le droit reste, et on peut recommencer", async () => {
      const { authorization, changeRight, readers, writers } = setup();
      vi.spyOn(authorization, 'replaceRelationship').mockRejectedValueOnce(new Error('OpenFGA injoignable'));

      const { outcome } = await changeRight('bilal', 'write');

      expect(outcome).toMatchObject({
        type: 'objective-collaboration.change-right.failed',
        payload: { right: 'write', code: 'UNKNOWN_ERROR', message: 'OpenFGA injoignable' },
      });
      await expect(readers()).resolves.toEqual(['bilal', 'carole']);

      await changeRight('bilal', 'write');
      await expect(writers()).resolves.toEqual(['bilal']);
    });
  });
});

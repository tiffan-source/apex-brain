import { InMemoryAuthorization } from '@org/authorization';
import { CollaborationService } from './collaboration.service';

/** Ce que le workflow d'invitation demande à ce service se teste avec lui (`objective-invitation.workflow.spec.ts`). */
describe('CollaborationService', () => {
  const tournoi = { type: 'objective', id: 'tournoi' };
  const voyage = { type: 'objective', id: 'voyage' };

  /** Alice possède le tournoi et le voyage. Bilal collabore aux deux, Carole au tournoi. */
  const setup = () => {
    const authorization = new InMemoryAuthorization();
    for (const resource of [tournoi, voyage]) {
      authorization.grant({ userId: 'alice', relation: 'owner', resource });
      authorization.grant({ userId: 'bilal', relation: 'reader', resource });
    }
    authorization.grant({ userId: 'carole', relation: 'reader', resource: tournoi });

    return {
      authorization,
      collaboration: new CollaborationService(authorization),
      readers: (resource: typeof tournoi) => authorization.listUsers({ relation: 'reader', resource }),
      owners: (resource: typeof tournoi) => authorization.listUsers({ relation: 'owner', resource }),
    };
  };

  describe('quitter', () => {
    it("met fin à la collaboration de la personne, sur cet objectif seulement ; elle n'a plus rien à y quitter", async () => {
      const { collaboration, readers, owners } = setup();

      const result = await collaboration.leave({ userId: 'bilal', objectiveId: 'tournoi' });

      expect(result).toEqual({ success: true, data: undefined });
      await expect(readers(tournoi)).resolves.toEqual(['carole']);
      await expect(readers(voyage)).resolves.toEqual(['bilal']);
      await expect(owners(tournoi)).resolves.toEqual(['alice']);

      const again = await collaboration.leave({ userId: 'bilal', objectiveId: 'tournoi' });
      expect(again).toMatchObject({ success: false, error: { code: 'OBJECTIVE_NOT_FOUND' } });
    });

    it.each([
      ['son objectif', false],
      ['son objectif, même avec un droit de collaboratrice en plus', true],
    ])('refuse à la propriétaire de quitter %s, où rien ne change', async (_, alsoReader) => {
      const { authorization, collaboration, readers, owners } = setup();
      if (alsoReader) authorization.grant({ userId: 'alice', relation: 'reader', resource: tournoi });
      const before = await readers(tournoi);

      const result = await collaboration.leave({ userId: 'alice', objectiveId: 'tournoi' });

      expect(result).toEqual({
        success: false,
        error: {
          code: 'OWNER_CANNOT_LEAVE',
          message: expect.any(String),
          metadata: { objectiveId: 'tournoi' },
        },
      });
      await expect(owners(tournoi)).resolves.toEqual(['alice']);
      await expect(readers(tournoi)).resolves.toEqual(before);
    });

    it.each([
      ['une personne étrangère à cet objectif', 'carole', 'voyage'],
      ['un objectif inconnu', 'bilal', 'inconnu'],
    ])("ne trouve pas l'objectif pour %s", async (_, userId, objectiveId) => {
      const { collaboration, readers } = setup();

      const result = await collaboration.leave({ userId, objectiveId });

      expect(result).toEqual({
        success: false,
        error: { code: 'OBJECTIVE_NOT_FOUND', message: expect.any(String), metadata: { objectiveId } },
      });
      await expect(readers(tournoi)).resolves.toEqual(['bilal', 'carole']);
      await expect(readers(voyage)).resolves.toEqual(['bilal']);
    });

    it.each(['check', 'deleteRelationship'] as const)(
      "rend UNKNOWN_ERROR quand l'autorisation est en panne (%s), et la collaboration reste",
      async (failing) => {
        const { authorization, collaboration, readers } = setup();
        vi.spyOn(authorization, failing).mockRejectedValue(new Error('OpenFGA injoignable'));

        const result = await collaboration.leave({ userId: 'bilal', objectiveId: 'tournoi' });

        expect(result).toEqual({
          success: false,
          error: { code: 'UNKNOWN_ERROR', message: 'OpenFGA injoignable' },
        });
        await expect(readers(tournoi)).resolves.toEqual(['bilal', 'carole']);
      },
    );
  });
});

import { InMemoryAuthorization } from '@org/authorization';
import { Collaboration } from '@org/collaboration';
import { OpenFgaCollaborationRepository } from './collaboration.repository';

/**
 * Le dépôt ne parle qu'au port `Authorization` : on vérifie ici ce qu'il lui demande, sur l'autorisation en mémoire,
 * qui ne déduit rien. Ce qu'OpenFGA en fait se vérifie sur un vrai serveur, à travers l'API
 * (`apps/api/test/integration`).
 */
describe('OpenFgaCollaborationRepository', () => {
  const tournoi = { type: 'objective', id: 'tournoi' };
  const voyage = { type: 'objective', id: 'voyage' };

  /** Alice possède le tournoi ; Bilal y lit, comme au voyage ; Carole lit le tournoi. */
  const setup = () => {
    const authorization = new InMemoryAuthorization();
    authorization.grant({ userId: 'alice', relation: 'owner', resource: tournoi });
    authorization.grant({ userId: 'bilal', relation: 'reader', resource: tournoi });
    authorization.grant({ userId: 'bilal', relation: 'reader', resource: voyage });
    authorization.grant({ userId: 'carole', relation: 'reader', resource: tournoi });

    return { authorization, repository: new OpenFgaCollaborationRepository(authorization) };
  };

  it('reconnaît la propriétaire à sa relation `owner`, sur cette ressource seulement', async () => {
    const { repository } = setup();

    await expect(repository.isOwner('alice', tournoi)).resolves.toBe(true);
    await expect(repository.isOwner('alice', voyage)).resolves.toBe(false);
    await expect(repository.isOwner('bilal', tournoi)).resolves.toBe(false);
  });

  it('retrouve la collaboration de qui a la relation `reader`, avec le droit de lecture', async () => {
    const { repository } = setup();

    await expect(repository.find('bilal', tournoi)).resolves.toEqual(
      new Collaboration('bilal', tournoi, 'read'),
    );
    await expect(repository.find('carole', voyage)).resolves.toBeNull();
    // La propriétaire participe, mais ne collabore pas.
    await expect(repository.find('alice', tournoi)).resolves.toBeNull();
  });

  it("n'efface que la relation de cette collaboration : ni celles des autres, ni les siennes ailleurs", async () => {
    const { authorization, repository } = setup();

    await repository.delete(new Collaboration('bilal', tournoi, 'read'));

    await expect(authorization.listUsers({ relation: 'reader', resource: tournoi })).resolves.toEqual([
      'carole',
    ]);
    await expect(authorization.listUsers({ relation: 'reader', resource: voyage })).resolves.toEqual([
      'bilal',
    ]);
    await expect(authorization.listUsers({ relation: 'owner', resource: tournoi })).resolves.toEqual([
      'alice',
    ]);
  });

  it("laisse passer une panne de l'autorisation, sans en faire une réponse", async () => {
    const { authorization, repository } = setup();
    vi.spyOn(authorization, 'check').mockRejectedValue(new Error('OpenFGA ne répond pas'));
    vi.spyOn(authorization, 'deleteRelationship').mockRejectedValue(new Error('OpenFGA ne répond pas'));

    await expect(repository.isOwner('alice', tournoi)).rejects.toThrow('OpenFGA ne répond pas');
    await expect(repository.find('bilal', tournoi)).rejects.toThrow('OpenFGA ne répond pas');
    await expect(repository.delete(new Collaboration('bilal', tournoi, 'read'))).rejects.toThrow(
      'OpenFGA ne répond pas',
    );
  });
});

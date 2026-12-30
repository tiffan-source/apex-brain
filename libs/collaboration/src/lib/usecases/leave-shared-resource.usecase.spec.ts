import { InMemoryCollaborationRepository } from '../../testing';
import { Collaboration } from '../models/collaboration';
import { LeaveSharedResourceUsecase } from './leave-shared-resource.usecase';

describe('LeaveSharedResourceUsecase', () => {
  const tournoi = { type: 'objective', id: 'tournoi' };
  const voyage = { type: 'objective', id: 'voyage' };
  /** Le même id, pour une ressource d'un autre type : ce n'est pas le tournoi. */
  const carnet = { type: 'document', id: 'tournoi' };

  /** Alice possède le tournoi et le voyage. Bilal collabore aux deux et au carnet, Carole au tournoi. */
  const setup = () => {
    const repository = new InMemoryCollaborationRepository();
    repository.owners.push({ ownerId: 'alice', resource: tournoi }, { ownerId: 'alice', resource: voyage });
    repository.collaborations.push(
      new Collaboration('bilal', tournoi, 'read'),
      new Collaboration('bilal', voyage, 'read'),
      new Collaboration('bilal', carnet, 'read'),
      new Collaboration('carole', tournoi, 'read'),
    );

    return { repository, usecase: new LeaveSharedResourceUsecase(repository) };
  };

  it('met fin à la collaboration de la personne, sur cette ressource seulement', async () => {
    const { repository, usecase } = setup();

    const result = await usecase.execute({ userId: 'bilal', resource: tournoi });

    expect(result).toEqual({ success: true, data: undefined });
    expect(repository.collaborations).toEqual([
      new Collaboration('bilal', voyage, 'read'),
      new Collaboration('bilal', carnet, 'read'),
      new Collaboration('carole', tournoi, 'read'),
    ]);
  });

  it('refuse à la propriétaire de quitter sa ressource (OWNER_CANNOT_LEAVE), sans toucher à personne', async () => {
    const { repository, usecase } = setup();

    const result = await usecase.execute({ userId: 'alice', resource: tournoi });

    expect(result).toEqual({
      success: false,
      error: {
        code: 'OWNER_CANNOT_LEAVE',
        message: 'The owner cannot leave objective tournoi',
        metadata: { resource: tournoi },
      },
    });
    expect(repository.collaborations).toHaveLength(4);
    expect(repository.owners).toHaveLength(2);
  });

  it('fait passer la propriété avant un droit de collaborateur : la propriétaire ne perd pas ce droit non plus', async () => {
    const { repository, usecase } = setup();
    repository.collaborations.push(new Collaboration('alice', tournoi, 'read'));

    const result = await usecase.execute({ userId: 'alice', resource: tournoi });

    expect(result).toMatchObject({ success: false, error: { code: 'OWNER_CANNOT_LEAVE' } });
    expect(repository.collaborations).toHaveLength(5);
  });

  it("signale COLLABORATION_NOT_FOUND à qui ne collabore pas à la ressource, ou l'a déjà quittée", async () => {
    const { repository, usecase } = setup();

    await expect(usecase.execute({ userId: 'david', resource: tournoi })).resolves.toEqual({
      success: false,
      error: {
        code: 'COLLABORATION_NOT_FOUND',
        message: 'No collaboration of david on objective tournoi',
        metadata: { userId: 'david', resource: tournoi },
      },
    });
    // Carole collabore au tournoi, pas au voyage.
    await expect(usecase.execute({ userId: 'carole', resource: voyage })).resolves.toMatchObject({
      success: false,
      error: { code: 'COLLABORATION_NOT_FOUND' },
    });

    await usecase.execute({ userId: 'bilal', resource: tournoi });

    await expect(usecase.execute({ userId: 'bilal', resource: tournoi })).resolves.toMatchObject({
      success: false,
      error: { code: 'COLLABORATION_NOT_FOUND' },
    });
    expect(repository.collaborations).toHaveLength(3);
  });

  it.each(['isOwner', 'find', 'delete'] as const)(
    'ne fait passer une panne du dépôt (%s) ni pour un départ, ni pour un refus : UNKNOWN_ERROR',
    async (method) => {
      const { repository, usecase } = setup();
      vi.spyOn(repository, method).mockRejectedValue(new Error('the store is down'));

      const result = await usecase.execute({ userId: 'bilal', resource: tournoi });

      expect(result).toEqual({
        success: false,
        error: { code: 'UNKNOWN_ERROR', message: 'the store is down' },
      });
      expect(repository.collaborations).toHaveLength(4);
    },
  );
});

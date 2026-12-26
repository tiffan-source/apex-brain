import { InMemoryInvitationRepository } from '../../testing';
import { InviteInput, InviteUsecase } from './invite.usecase';

describe('InviteUsecase', () => {
  const setup = () => {
    const repository = new InMemoryInvitationRepository();
    const usecase = new InviteUsecase(repository);
    let count = 0;
    const invite = (input: Partial<InviteInput> = {}) =>
      usecase.execute({
        id: `invitation-${++count}`,
        recipient: 'bilal@apex.test',
        inviter: 'alice@apex.test',
        resource: { type: 'document', id: 'd1' },
        right: 'read',
        ...input,
      });
    return { repository, invite };
  };

  it("invite une adresse sur une ressource, quel qu'en soit le type", async () => {
    const { repository, invite } = setup();

    await expect(invite()).resolves.toEqual({ success: true, data: { id: 'invitation-1' } });

    expect(repository.invitations).toMatchObject([
      {
        id: 'invitation-1',
        recipient: 'bilal@apex.test',
        resource: { type: 'document', id: 'd1' },
        right: 'read',
      },
    ]);
  });

  it('refuse sa propre adresse, même écrite autrement, sans rien enregistrer', async () => {
    const { repository, invite } = setup();

    await expect(invite({ recipient: ' Alice@Apex.test ' })).resolves.toMatchObject({
      success: false,
      error: { code: 'CANNOT_INVITE_YOURSELF' },
    });
    expect(repository.invitations).toEqual([]);
  });

  it('refuse une adresse déjà invitée sur la même ressource, même écrite autrement', async () => {
    const { repository, invite } = setup();
    await invite();

    await expect(invite({ recipient: 'BILAL@apex.test ' })).resolves.toMatchObject({
      success: false,
      error: { code: 'ALREADY_INVITED' },
    });
    expect(repository.invitations).toHaveLength(1);
  });

  it('accepte la même adresse sur une autre ressource, et une autre adresse sur la même', async () => {
    const { repository, invite } = setup();
    await invite();

    await invite({ resource: { type: 'document', id: 'd2' } });
    await invite({ resource: { type: 'objective', id: 'd1' } });
    await invite({ recipient: 'carole@apex.test' });

    expect(repository.invitations).toHaveLength(4);
  });
});

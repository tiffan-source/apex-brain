import { Collaboration } from './collaboration';
import { Invitation } from './invitation';

describe('Invitation', () => {
  it("tient l'adresse invitée en minuscules et sans espaces autour", () => {
    const invitation = new Invitation('i1', 'o1', '  Bob@Apex.TEST ', 'read', new Date());

    expect(invitation.email).toBe('bob@apex.test');
  });

  it("vise une adresse quelle que soit la façon dont elle est écrite, et aucune autre", () => {
    const invitation = new Invitation('i1', 'o1', 'bob@apex.test', 'read', new Date());

    expect(invitation.isSentTo(' BOB@apex.test')).toBe(true);
    expect(invitation.isSentTo('alice@apex.test')).toBe(false);
  });

  it("acceptée, devient la collaboration de la personne sur l'objectif, avec le droit proposé", () => {
    const acceptedAt = new Date('2026-12-17T10:00:00Z');
    const invitation = new Invitation('i1', 'o1', 'bob@apex.test', 'write', new Date('2026-12-16'));

    const collaboration = invitation.accept('bob', acceptedAt);

    expect(collaboration).toBeInstanceOf(Collaboration);
    expect(collaboration).toMatchObject({
      objectiveId: 'o1',
      collaboratorId: 'bob',
      right: 'write',
      createdAt: acceptedAt,
    });
  });
});

describe('Collaboration', () => {
  it('change de droit, et garde sa date d’entrée', () => {
    const createdAt = new Date('2026-12-17');
    const collaboration = new Collaboration('o1', 'bob', 'read', createdAt);

    collaboration.changeRight('write');

    expect(collaboration.right).toBe('write');
    expect(collaboration.createdAt).toBe(createdAt);
  });
});

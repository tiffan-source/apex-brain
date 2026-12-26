import { Invitation } from './invitation';

describe('Invitation', () => {
  it("garde une seule écriture d'une adresse", () => {
    const invitation = new Invitation('i1', ' Bilal@Apex.test ', { type: 'document', id: 'd1' }, 'read');

    expect(invitation.recipient).toBe('bilal@apex.test');
  });
});

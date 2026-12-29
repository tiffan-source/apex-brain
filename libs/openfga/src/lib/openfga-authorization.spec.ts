import { OpenFgaAuthorization } from './openfga-authorization';

/** Ce qu'OpenFGA répond se vérifie sur un vrai serveur, à travers l'API (`apps/api/test/integration`). */
describe('OpenFgaAuthorization', () => {
  it("refuse sans interroger OpenFGA une personne dont il ne saurait pas lire l'id", async () => {
    const unreachable = new OpenFgaAuthorization({
      apiUrl: 'http://127.0.0.1:1',
      storeId: '01ARZ3NDEKTSV4RRFFQ69G5FAV',
      modelId: '01ARZ3NDEKTSV4RRFFQ69G5FAV',
    });

    for (const userId of ['alice#x', '*', 'alice b', 'user:alice']) {
      const request = { userId, relation: 'reader', resource: { type: 'objective', id: 'o1' } };
      expect(await unreachable.check(request)).toBe(false);
    }
  });

  // Le SDK réessaie quelques fois avant d'abandonner : environ deux secondes.
  it("lance une panne d'OpenFGA, au lieu d'en faire un refus ou un accord", async () => {
    const unreachable = new OpenFgaAuthorization({
      apiUrl: 'http://127.0.0.1:1',
      storeId: '01ARZ3NDEKTSV4RRFFQ69G5FAV',
      modelId: '01ARZ3NDEKTSV4RRFFQ69G5FAV',
    });

    await expect(
      unreachable.check({
        userId: 'alice',
        relation: 'can_view_participants',
        resource: { type: 'objective', id: 'o1' },
      }),
    ).rejects.toThrow('ECONNREFUSED');
  }, 20_000);
});

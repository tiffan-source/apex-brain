import { OpenFgaObjectiveAccess } from './openfga-objective-access';

/** Ce qu'OpenFGA répond se vérifie sur un vrai serveur, à travers l'API (`apps/api/test/integration`). */
describe('OpenFgaObjectiveAccess', () => {
  // Le SDK réessaie quelques fois avant d'abandonner : environ deux secondes.
  it("lance une panne d'OpenFGA, au lieu d'en faire un refus ou un accord", async () => {
    const unreachable = new OpenFgaObjectiveAccess({
      apiUrl: 'http://127.0.0.1:1',
      storeId: '01ARZ3NDEKTSV4RRFFQ69G5FAV',
      modelId: '01ARZ3NDEKTSV4RRFFQ69G5FAV',
    });

    await expect(unreachable.allows('alice', 'can_view_participants', 'o1')).rejects.toThrow('ECONNREFUSED');
  }, 20_000);
});

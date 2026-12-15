import { FakeFirestore } from '../testing/fake-firestore';
import { FirebaseAkariRuleSource } from './firebase-akari-rule-source';

describe("Règles d'Akari dans Firestore", () => {
  it("lit la règle d'un rôle dans le document qui porte son nom", async () => {
    const firestore = new FakeFirestore();
    firestore.put('akari-rules/standard', { messageLimit: 3, window: 'total' });
    const rules = new FirebaseAkariRuleSource({ db: firestore });

    await expect(rules.forRoles(['standard'])).resolves.toEqual({
      standard: { messageLimit: 3, window: 'total' },
    });
  });

  it("ne rend rien pour un rôle qui n'a pas de document : il n'a pas de règle", async () => {
    const firestore = new FakeFirestore();
    firestore.put('akari-rules/standard', { messageLimit: 3, window: 'total' });
    const rules = new FirebaseAkariRuleSource({ db: firestore });

    const found = await rules.forRoles(['standard', 'premium']);

    expect(found).toEqual({ standard: { messageLimit: 3, window: 'total' } });
    expect(found).not.toHaveProperty('premium');
    await expect(rules.forRoles(['admin'])).resolves.toEqual({});
  });

  it("ne garde d'un document que la règle : un droit ajouté plus tard dans la console ne la casse pas", async () => {
    const firestore = new FakeFirestore();
    firestore.put('akari-rules/premium', {
      messageLimit: null,
      window: 'month',
      allowedModels: ['gemini-3.8-pro'],
    });
    const rules = new FirebaseAkariRuleSource({ db: firestore });

    await expect(rules.forRoles(['premium'])).resolves.toStrictEqual({
      premium: { messageLimit: null, window: 'month' },
    });
  });

  it('relit les règles à chaque appel : un réglage fait dans la console vaut dès la lecture suivante', async () => {
    const firestore = new FakeFirestore();
    firestore.put('akari-rules/standard', { messageLimit: 3, window: 'total' });
    const rules = new FirebaseAkariRuleSource({ db: firestore });
    await rules.forRoles(['standard']);

    firestore.put('akari-rules/standard', { messageLimit: 10, window: 'day' });
    await expect(rules.forRoles(['standard'])).resolves.toEqual({
      standard: { messageLimit: 10, window: 'day' },
    });

    firestore.remove('akari-rules/standard');
    await expect(rules.forRoles(['standard'])).resolves.toEqual({});
  });

  it('laisse remonter une panne de Firestore : jamais de règle inventée à la place', async () => {
    const firestore = new FakeFirestore();
    firestore.put('akari-rules/premium', { messageLimit: null, window: 'total' });
    const rules = new FirebaseAkariRuleSource({ db: firestore });
    const outage = new Error('14 UNAVAILABLE: No connection established');

    firestore.goDown(outage);

    await expect(rules.forRoles(['premium'])).rejects.toBe(outage);
  });

  it.each([
    ['sans limite', { window: 'total' }],
    ['une limite en texte', { messageLimit: '3', window: 'total' }],
    ['une limite négative', { messageLimit: -1, window: 'total' }],
    ['une limite à virgule', { messageLimit: 2.5, window: 'total' }],
    ['sans fenêtre', { messageLimit: 3 }],
    ['une fenêtre inconnue', { messageLimit: 3, window: 'week' }],
  ])(
    'refuse une règle mal saisie dans la console (%s), en nommant son document, plutôt que de la lire de travers',
    async (_case, document) => {
      const firestore = new FakeFirestore();
      firestore.put('akari-rules/standard', document);
      firestore.put('akari-rules/premium', { messageLimit: null, window: 'total' });
      const rules = new FirebaseAkariRuleSource({ db: firestore });

      await expect(rules.forRoles(['premium', 'standard'])).rejects.toThrow(/akari-rules\/standard/);
    },
  );
});

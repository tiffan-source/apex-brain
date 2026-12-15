import declared from '../../../firestore.indexes.json';
import { FakeFirestore } from '../testing/fake-firestore';
import { FirebaseAkariUsageJournal } from './firebase-akari-usage-journal';

describe("Journal d'usage d'Akari dans Firestore", () => {
  const at = new Date('2027-01-15T10:00:00.000Z');

  /** Une Firestore qui a les index déclarés dans le dépôt (`firestore.indexes.json`), et eux seuls. */
  const deployedFirestore = () => new FakeFirestore({ indexes: declared.indexes });

  it("enregistre un tour sous l'id de la réponse d'Akari, et le compte à la personne", async () => {
    const firestore = deployedFirestore();
    const journal = new FirebaseAkariUsageJournal({ db: firestore });

    await journal.record('reply-1', { ownerId: 'alice', objectiveId: 'o1', at });

    await expect(journal.countSince('alice', null)).resolves.toBe(1);
    expect(firestore.read('akari-usages/reply-1')).toEqual({ ownerId: 'alice', objectiveId: 'o1', at });
  });

  it("ne compte qu'une fois un tour rejoué sous le même id de réponse, à sa première date", async () => {
    const firestore = deployedFirestore();
    const journal = new FirebaseAkariUsageJournal({ db: firestore });

    await journal.record('reply-1', { ownerId: 'alice', objectiveId: 'o1', at });
    await journal.record('reply-1', {
      ownerId: 'alice',
      objectiveId: 'o1',
      at: new Date('2027-01-16T08:00:00.000Z'),
    });

    await expect(journal.countSince('alice', null)).resolves.toBe(1);
    expect(firestore.read('akari-usages/reply-1')).toMatchObject({ at });
  });

  it("compte les tours d'une seule personne, depuis le début de la fenêtre compris", async () => {
    const journal = new FirebaseAkariUsageJournal({ db: deployedFirestore() });
    const midnight = new Date('2027-01-15T00:00:00.000Z');
    await journal.record('r1', {
      ownerId: 'alice',
      objectiveId: 'o1',
      at: new Date('2027-01-14T23:59:59.999Z'),
    });
    await journal.record('r2', { ownerId: 'alice', objectiveId: 'o2', at: midnight });
    await journal.record('r3', { ownerId: 'alice', objectiveId: 'o1', at });
    await journal.record('r4', { ownerId: 'bob', objectiveId: 'o3', at });

    await expect(journal.countSince('alice', null)).resolves.toBe(3);
    await expect(journal.countSince('alice', midnight)).resolves.toBe(2);
    await expect(journal.countSince('bob', midnight)).resolves.toBe(1);
    await expect(journal.countSince('carol', null)).resolves.toBe(0);
  });

  it("ne compte dans une fenêtre qu'avec l'index composite déclaré dans le dépôt", async () => {
    const midnight = new Date('2027-01-15T00:00:00.000Z');

    // Un projet sans cet index : compter depuis toujours (fenêtre `total`) passe, une fenêtre non.
    const withoutIndex = new FirebaseAkariUsageJournal({ db: new FakeFirestore() });
    await expect(withoutIndex.countSince('alice', null)).resolves.toBe(0);
    await expect(withoutIndex.countSince('alice', midnight)).rejects.toThrow(/requires an index/);

    const journal = new FirebaseAkariUsageJournal({ db: deployedFirestore() });
    await expect(journal.countSince('alice', midnight)).resolves.toBe(0);
  });

  it("laisse remonter une panne de Firestore, au comptage comme à l'enregistrement", async () => {
    const firestore = deployedFirestore();
    const journal = new FirebaseAkariUsageJournal({ db: firestore });
    const outage = new Error('14 UNAVAILABLE: No connection established');

    firestore.goDown(outage);

    await expect(journal.countSince('alice', null)).rejects.toBe(outage);
    await expect(journal.record('reply-1', { ownerId: 'alice', objectiveId: 'o1', at })).rejects.toBe(outage);
  });
});

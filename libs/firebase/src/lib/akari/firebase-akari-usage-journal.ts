import { AkariUsage, AkariUsageJournal } from '@org/akari-access';

const COLLECTION = 'akari-usages';

/** Une requête sur les usages : des filtres, puis un comptage fait par Firestore. */
interface AkariUsageQuery {
  where(field: string, op: '==' | '>=', value: unknown): AkariUsageQuery;
  count(): { get(): Promise<{ data(): { count: number } }> };
}

/** Le strict nécessaire de Firestore pour tenir le journal, remplaçable dans les tests. */
export interface AkariUsageDocuments {
  collection(name: string): AkariUsageQuery & {
    doc(id: string): { create(data: Record<string, unknown>): Promise<unknown> };
  };
}

/**
 * Le journal d'usage d'Akari dans Firestore : un document par tour réussi, dont l'id est celui de la
 * réponse d'Akari (docs/adr/0009-droits-akari.md). Il ne dépend d'aucun objectif et rien ne le purge.
 */
export class FirebaseAkariUsageJournal extends AkariUsageJournal {
  constructor(private readonly firebase: { db: AkariUsageDocuments }) {
    super();
  }

  /** Firestore compte lui-même (`count()`) : aucun document du journal n'est téléchargé. */
  async countSince(ownerId: string, since: Date | null): Promise<number> {
    const ofOwner = this.firebase.db.collection(COLLECTION).where('ownerId', '==', ownerId);
    const inWindow = since === null ? ofOwner : ofOwner.where('at', '>=', since);

    return (await inWindow.count().get()).data().count;
  }

  /**
   * `create` plutôt que `set` : Firestore refuse d'écrire un document qui existe déjà. Un tour rejoué
   * garde ainsi sa première date, en une seule écriture et sans lecture préalable.
   */
  async record(id: string, { ownerId, objectiveId, at }: AkariUsage): Promise<void> {
    try {
      await this.firebase.db.collection(COLLECTION).doc(id).create({ ownerId, objectiveId, at });
    } catch (error) {
      if (!isAlreadyExists(error)) throw error;
    }
  }
}

/** Le code gRPC `ALREADY_EXISTS`, celui d'un `create` sur un document existant. */
const ALREADY_EXISTS = 6;

function isAlreadyExists(error: unknown): boolean {
  return typeof error === 'object' && error !== null && (error as { code?: unknown }).code === ALREADY_EXISTS;
}

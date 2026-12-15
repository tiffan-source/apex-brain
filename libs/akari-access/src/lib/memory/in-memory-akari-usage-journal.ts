import { AkariUsage, AkariUsageJournal } from '../protocols/akari-usage-journal';

/**
 * Le journal d'usage en mémoire (perdu au redémarrage) : pour le développement local
 * (`AKARI_ACCESS_STORE=memory`) et les tests. En production, il vit dans Firestore
 * (`FirebaseAkariUsageJournal`).
 */
export class InMemoryAkariUsageJournal extends AkariUsageJournal {
  readonly usages = new Map<string, AkariUsage>();

  async countSince(ownerId: string, since: Date | null): Promise<number> {
    return [...this.usages.values()].filter(
      (usage) => usage.ownerId === ownerId && (since === null || usage.at >= since),
    ).length;
  }

  async record(id: string, usage: AkariUsage): Promise<void> {
    if (!this.usages.has(id)) this.usages.set(id, { ...usage });
  }
}

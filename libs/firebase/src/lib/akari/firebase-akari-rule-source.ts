import { AKARI_WINDOWS, AkariRule, AkariRules, AkariRuleSource, AkariWindow } from '@org/akari-access';
import type { Role } from '@org/user';

const COLLECTION = 'akari-rules';

/** Le strict nécessaire de Firestore pour lire les règles, remplaçable dans les tests. */
export interface AkariRuleDocuments {
  collection(name: string): {
    doc(id: string): {
      get(): Promise<{ exists: boolean; data(): Record<string, unknown> | undefined }>;
    };
  };
}

/**
 * Les règles d'Akari dans Firestore : un document par rôle, dont l'id est le nom du rôle. Elles se
 * règlent à la main dans la console (docs/adr/0009-droits-akari.md) : relues à chaque appel, sans cache.
 */
export class FirebaseAkariRuleSource extends AkariRuleSource {
  constructor(private readonly firebase: { db: AkariRuleDocuments }) {
    super();
  }

  async forRoles(roles: readonly Role[]): Promise<AkariRules> {
    const found: AkariRules = {};

    for (const role of roles) {
      const snapshot = await this.firebase.db.collection(COLLECTION).doc(role).get();
      const data = snapshot.exists ? snapshot.data() : undefined;
      if (data) found[role] = toRule(role, data);
    }

    return found;
  }
}

/**
 * La règle d'un document, sans les champs que cette version ne connaît pas. Une règle saisie de travers
 * (limite absente ou en texte, fenêtre inconnue) est une erreur, jamais une règle devinée : une limite
 * manquante ne doit pas passer pour « illimité ».
 */
function toRule(role: Role, { messageLimit, window }: Record<string, unknown>): AkariRule {
  const limitIsValid =
    messageLimit === null ||
    (typeof messageLimit === 'number' && Number.isInteger(messageLimit) && messageLimit >= 0);
  const windowIsValid = AKARI_WINDOWS.includes(window as AkariWindow);

  if (!limitIsValid || !windowIsValid) {
    throw new Error(
      `Malformed Akari rule in ${COLLECTION}/${role}: expected messageLimit (a whole number, or null for ` +
        `unlimited) and window (${AKARI_WINDOWS.join(', ')}), got ${JSON.stringify({ messageLimit, window })}`,
    );
  }

  return { messageLimit: messageLimit as number | null, window: window as AkariWindow };
}

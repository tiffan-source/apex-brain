/**
 * L'état d'une instance tel qu'il est stocké : lisible (sa valeur et son contexte, pour la console ou un
 * ancien format), et restaurable (le snapshot XState). C'est le dernier snapshot de l'instance, celui de
 * son état final compris : une instance terminée garde le sien.
 */
export type StoredWorkflowState<TContext = unknown, TValue = unknown> = {
  /** La clé de l'instance (l'objectif, pour l'assistant). */
  id: string;
  value: TValue;
  context: TContext;
  /**
   * Le snapshot XState complet (`actor.getPersistedSnapshot()`), opaque pour le stockage : il contient les
   * étapes en cours, que la restauration relance. Celui d'une instance terminée dit qu'elle l'est
   * (`status: 'done'`) : le runtime ne la restaure pas. Absent des documents d'un ancien format.
   */
  persistedSnapshot?: unknown;
  /** Dernière écriture (ISO 8601). */
  updatedAt?: string;
};

/**
 * Où le runtime garde l'état de ses instances. Implémenté par l'infrastructure (Firestore dans
 * `@org/firebase`), en mémoire pour les tests et le développement. Un état n'en sort que par `delete` :
 * le runtime y laisse celui d'une instance terminée, et ce que dure cette trace dépend du stockage
 * choisi par chaque workflow.
 */
export abstract class WorkflowStateStore<TContext = unknown, TValue = unknown> {
  abstract save(state: StoredWorkflowState<TContext, TValue>): Promise<void>;
  abstract findById(id: string): Promise<StoredWorkflowState<TContext, TValue> | null>;
  /** Sans effet si cette instance n'a pas d'état stocké. */
  abstract delete(id: string): Promise<void>;
}

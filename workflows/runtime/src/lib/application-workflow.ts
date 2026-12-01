import type { AnyStateMachine } from 'xstate';
import type { WorkflowRuntime } from './workflow-runtime';

/**
 * Un workflow applicatif : ce que l'application appelle pour faire avancer un workflow (ses gestes et leurs
 * règles), par-dessus le runtime qui héberge ses instances.
 *
 * Écrire un workflow, c'est étendre cette classe :
 *
 * 1. recevoir dans son constructeur tout ce dont il a besoin : les ports de sa machine, où garder l'état de
 *    ses instances, où publier ses événements ;
 * 2. dire dans `buildRuntime` comment bâtir son runtime : sa machine, sa définition, son stockage ;
 * 3. écrire ses gestes, qui demandent leurs instances à `this.runtime`.
 *
 * Tout ce qui fait le workflow se lit ainsi dans sa classe. Qui l'héberge (l'API) ne bâtit ni machine, ni
 * définition, ni runtime : il construit le workflow avec ses dépendances, et lui doit seulement son cycle
 * de vie, le même pour tous (`evictIdle` de temps en temps, `shutdown` à l'arrêt).
 */
export abstract class ApplicationWorkflow<TMachine extends AnyStateMachine> {
  private built?: WorkflowRuntime<TMachine>;

  /**
   * Bâtir le runtime de ce workflow : un `WorkflowRuntime` muni de sa définition (son nom, sa machine, ce
   * qu'il fait des faits qu'elle annonce…), de son stockage et de ses options.
   *
   * La classe mère choisit le moment : une seule fois, au premier besoin, donc une fois la classe fille
   * entièrement construite (ses champs sont là). Ne jamais l'appeler soi-même : passer par `this.runtime`.
   */
  protected abstract buildRuntime(): WorkflowRuntime<TMachine>;

  /** Le runtime de ce workflow, bâti au premier accès. */
  protected get runtime(): WorkflowRuntime<TMachine> {
    return (this.built ??= this.buildRuntime());
  }

  /** Le nombre d'instances en mémoire. */
  get activeInstanceCount(): number {
    return this.built?.activeCount ?? 0;
  }

  /**
   * Libérer la mémoire des instances au repos depuis plus que le délai d'inactivité. Elles restent stockées
   * et seront restaurées au prochain accès. Rend les clés libérées.
   */
  async evictIdle(now = Date.now()): Promise<string[]> {
    return this.built ? this.built.evictIdle(now) : [];
  }

  /** Attendre les sauvegardes en cours puis arrêter toutes les instances (arrêt du serveur). */
  async shutdown(): Promise<void> {
    await this.built?.shutdown();
  }

  /** Attendre que les sauvegardes parties soient faites, et leurs faits remis au workflow (tests). */
  async idle(): Promise<void> {
    await this.built?.idle();
  }
}

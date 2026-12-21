import type { AnyStateMachine } from 'xstate';
import type { WorkflowRuntime } from './workflow-runtime';

/**
 * Un workflow applicatif : ce que l'application appelle pour faire avancer un workflow (ses gestes et leurs
 * règles), par-dessus le runtime qui héberge ses instances.
 *
 * Écrire un workflow, c'est étendre cette classe :
 *
 * 1. décrire tout ce dont il a besoin (`TDependencies`) : les ports de sa machine, où garder l'état de ses
 *    instances, où publier ses événements. Le constructeur les reçoit et les garde dans `this.deps` ;
 * 2. dire dans `buildRuntime` comment bâtir son runtime : sa machine, sa définition, son stockage ;
 * 3. écrire ses gestes, qui demandent leurs instances à `this.runtime`. Un geste déclenche : il obtient
 *    l'instance, lui envoie un événement et rend la main, sans attendre que la machine ait fini son
 *    travail. Ce qu'elle en fait, elle l'annonce (`emit`) ; le workflow en fait ses événements
 *    (`onAnnouncement`) et le reste de l'application y réagit.
 *
 * Tout ce qui fait le workflow se lit ainsi dans sa classe. Qui l'héberge (l'API) ne bâtit ni machine, ni
 * définition, ni runtime : il construit le workflow avec ses dépendances, et lui doit seulement son cycle
 * de vie, le même pour tous (`evictIdle` de temps en temps, `shutdown` à l'arrêt).
 */
export abstract class ApplicationWorkflow<TMachine extends AnyStateMachine, TDependencies> {
  /** Le runtime de ce workflow : bâti par le constructeur, disponible dès que le workflow existe. */
  protected readonly runtime: WorkflowRuntime<TMachine>;

  /** Les dépendances d'abord, puis le runtime : `buildRuntime` les lit dans `this.deps`. */
  constructor(protected readonly deps: TDependencies) {
    this.runtime = this.buildRuntime();
  }

  /**
   * Bâtir le runtime de ce workflow : un `WorkflowRuntime` muni de sa définition (son nom, sa machine, ce
   * qu'il fait des faits qu'elle annonce…), de son stockage et de ses options.
   *
   * C'est ce constructeur qui l'appelle, une seule fois : le runtime existe dès que le workflow est
   * construit. Elle s'exécute donc **avant** le constructeur de la classe fille, dont les champs n'existent
   * pas encore. D'où la règle :
   *
   * - elle ne lit que `this.deps` ;
   * - ce qu'elle bâtit en chemin (la machine) reste dans ses variables locales, que les fonctions de la
   *   définition gardent à portée. Rangé dans un champ de la classe fille, il serait effacé quand elle
   *   crée ses champs, juste après ;
   * - une classe de workflow n'a donc besoin ni de constructeur ni de champs à elle.
   *
   * Les fonctions de la définition (`recover`, `onAnnouncement`…) ne s'exécutent que plus tard, une fois le
   * workflow construit : elles peuvent appeler ses méthodes.
   */
  protected abstract buildRuntime(): WorkflowRuntime<TMachine>;

  /** Le nombre d'instances en mémoire. */
  get activeInstanceCount(): number {
    return this.runtime.activeCount;
  }

  /**
   * Libérer la mémoire des instances au repos depuis plus que le délai d'inactivité. Elles restent stockées
   * et seront restaurées au prochain accès. Rend les clés libérées.
   */
  evictIdle(now = Date.now()): Promise<string[]> {
    return this.runtime.evictIdle(now);
  }

  /** Attendre les sauvegardes en cours puis arrêter toutes les instances (arrêt du serveur). */
  shutdown(): Promise<void> {
    return this.runtime.shutdown();
  }

  /** Attendre que les sauvegardes parties soient faites, et leurs faits remis au workflow (tests). */
  idle(): Promise<void> {
    return this.runtime.idle();
  }
}

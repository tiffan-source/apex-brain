import type { AnyStateMachine, ContextFrom, EmittedFrom, SnapshotFrom } from 'xstate';
import type { StoredWorkflowState } from './protocols/workflow-state-store';

/**
 * Un fait que la machine d'une instance a annoncé (`emit`), tel que le runtime le remet au workflow : il
 * n'y ajoute rien et n'en traduit rien.
 */
export type WorkflowAnnouncement<TMachine extends AnyStateMachine> = {
  /** La clé de l'instance qui l'annonce. */
  key: string;
  /** Le fait, tel que la machine l'a annoncé. */
  fact: EmittedFrom<TMachine>;
  /** L'état que la transition a produit : celui que le runtime vient de sauvegarder. */
  snapshot: SnapshotFrom<TMachine>;
};

/**
 * Ce qu'un workflow confie au runtime, dans son `buildRuntime` : son nom, sa machine (déjà munie de ses
 * ports), et ce que le runtime ne peut pas deviner seul. Le runtime ne sait rien d'autre du workflow.
 *
 * Rien ici ne dit si la machine finit ou non : le runtime héberge de la même façon celle qui revient au
 * repos indéfiniment et celle qui atteint un état final.
 */
export type WorkflowDefinition<TMachine extends AnyStateMachine> = {
  /** Le nom du workflow (`ai-assistant`). */
  name: string;
  machine: TMachine;
  /**
   * Rebâtir un snapshot quand l'état stocké n'a pas de snapshot XState restaurable (un ancien format, un
   * snapshot qui ne se relit plus). Sans lui, l'instance repart de l'état initial.
   */
  recover?: (state: StoredWorkflowState<ContextFrom<TMachine>>) => SnapshotFrom<TMachine>;
  /**
   * Une instance au repos peut quitter la mémoire : elle sera restaurée au besoin. Par défaut, au repos
   * veut dire sans étape en cours (aucun acteur invoqué).
   */
  isResting?: (snapshot: SnapshotFrom<TMachine>) => boolean;
  /**
   * Ce que le workflow fait des faits que sa machine annonce (`emit`) : c'est à lui, pas au runtime, d'en
   * faire les événements de l'application. Le runtime, seul à écouter les acteurs, les lui remet tels
   * quels : un par un, dans l'ordre, après avoir sauvegardé l'état qui les a produits (une panne du
   * stockage est journalisée, le fait est remis quand même). Une erreur d'`onAnnouncement` est
   * journalisée, elle n'atteint jamais la machine. Au plus une fois : un fait se perd si le serveur tombe
   * entre la sauvegarde et la remise.
   *
   * C'est aussi par là qu'on apprend la fin d'une instance : la machine qui atteint un état final annonce
   * son issue, et le runtime la remet ici une fois l'état final sauvegardé. Il n'y a pas d'autre moyen
   * d'attendre cette fin.
   */
  onAnnouncement?: (announcement: WorkflowAnnouncement<TMachine>) => void | Promise<void>;
};

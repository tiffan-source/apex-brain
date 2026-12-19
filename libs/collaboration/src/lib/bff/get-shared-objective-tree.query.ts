/**
 * BFF — lecture destinée aux clients d'Apex (web et mobile), pas au domaine : aucun geste ne s'en
 * sert (règle de lint). Le module Supabase l'implémente directement
 * (docs/adr/0006-commandes-et-bff.md).
 */
import { CollaborationRight } from '../models/right';

export type GetSharedObjectiveTreeInput = {
  /** La personne qui lit : seuls les arbres où elle est collaboratrice lui sont rendus. */
  collaboratorId: string;
};

export type SharedObjectiveTreeTask = {
  id: string;
  title: string;
  importance: number;
  urgency: number;
  done: boolean;
};

/**
 * Un objectif ou une étape d'un arbre partagé. De même forme que le nœud d'`objective-tree`, mais
 * déclaré ici : un domaine n'importe pas le type d'un autre.
 */
export type SharedObjectiveTreeNode = {
  id: string;
  title: string;
  description: string;
  why: string;
  dueDate: Date | null;
  /** Tel qu'enregistré en base : rien ne le tient à jour pour l'instant. */
  done: boolean;
  /** Sans ordre : les pas sont indépendants (triés par création pour un affichage stable). */
  tasks: SharedObjectiveTreeTask[];
  /** Sans ordre : les étapes sont indépendantes (triées par création pour un affichage stable). */
  subObjectives: SharedObjectiveTreeNode[];
};

/** Ce qu'un collaborateur voit en plus de l'arbre : son droit, et à qui est l'objectif. */
export type SharedObjectiveShare = {
  right: CollaborationRight;
  owner: { name: string; email: string };
};

/** Un objectif principal partagé avec la personne, avec tout son arbre. */
export type SharedObjective = SharedObjectiveTreeNode & SharedObjectiveShare;

export type GetSharedObjectiveTreeOutput = {
  /** Les objectifs principaux où la personne est collaboratrice : jamais les siens. */
  objectives: SharedObjective[];
};

/** Les objectifs partagés avec une personne, chacun avec tout son arbre, son droit et son propriétaire. */
export abstract class GetSharedObjectiveTreeQuery {
  abstract execute(input: GetSharedObjectiveTreeInput): Promise<GetSharedObjectiveTreeOutput>;
}

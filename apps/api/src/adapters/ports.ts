import { InteractiveAIProvider } from '@org/ai';
import { AkariRuleSource, AkariUsageJournal, Clock } from '@org/akari-access';
import { AuthProvider } from '@org/auth';
import { AddMessageCommand, GetConversationsQuery } from '@org/chat';
import { IdGenerator } from '@org/chore';
import { CollaborationRepository } from '@org/collaboration';
import { AccountLookup, EmailSender, InvitationEmailComposer } from '@org/collaboration-invitation';
import {
  GetInvitationsQuery,
  GetParticipantsQuery,
  GetSharedObjectiveTreeQuery,
} from '@org/collaboration/bff';
import { ObjectiveRepository, TaskRepository } from '@org/objective';
import { GetObjectiveTreeQuery } from '@org/objective/bff';
import { TreeLocator } from '@org/tree-access';
import { WorkflowStateStore } from '@org/workflow-runtime';

/**
 * Les ports que les modules métier attendent de l'infrastructure : ceux des domaines, ceux que les
 * workflows déclarent eux-mêmes, et ceux des mécanismes d'accès (le quota d'Akari, la place sur un
 * arbre). Un module d'adaptateurs (Supabase, Gemini, Firestore, Resend en production ; doublures en
 * mémoire dans les tests) fournit chacun d'eux : c'est le seul endroit où ces abstractions
 * rencontrent une implémentation.
 */
export const PORTS = [
  IdGenerator,
  ObjectiveRepository,
  TaskRepository,
  GetObjectiveTreeQuery,
  CollaborationRepository,
  TreeLocator,
  AccountLookup,
  InvitationEmailComposer,
  EmailSender,
  GetSharedObjectiveTreeQuery,
  GetParticipantsQuery,
  GetInvitationsQuery,
  AuthProvider,
  GetConversationsQuery,
  AddMessageCommand,
  InteractiveAIProvider,
  WorkflowStateStore,
  AkariRuleSource,
  AkariUsageJournal,
  Clock,
] as const;

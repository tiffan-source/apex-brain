import { InteractiveAIProvider } from '@org/ai';
import { AkariRuleSource, AkariUsageJournal, Clock } from '@org/akari-access';
import { AuthProvider } from '@org/auth';
import { AddMessageCommand, GetConversationsQuery } from '@org/chat';
import { IdGenerator } from '@org/chore';
import {
  AccountLookup,
  CollaborationRepository,
  EmailSender,
  InvitationEmailComposer,
  TreeLocator,
} from '@org/collaboration';
import {
  GetInvitationsQuery,
  GetParticipantsQuery,
  GetSharedObjectiveTreeQuery,
} from '@org/collaboration/bff';
import { ObjectiveRepository, TaskRepository } from '@org/objective';
import { GetObjectiveTreeQuery } from '@org/objective/bff';
import { WorkflowStateStore } from '@org/workflow-runtime';

/**
 * Les ports que les modules métier attendent de l'infrastructure. Un module d'adaptateurs (Supabase,
 * Gemini, Firestore, Resend en production ; doublures en mémoire dans les tests) fournit chacun d'eux :
 * c'est le seul endroit où les abstractions du domaine rencontrent une implémentation.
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

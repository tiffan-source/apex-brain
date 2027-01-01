import { InteractiveAIProvider } from '@org/ai';
import { AkariRuleSource, AkariUsageJournal, Clock } from '@org/akari-access';
import { AuthProvider } from '@org/auth';
import { Authorization } from '@org/authorization';
import { AddMessageCommand, GetConversationsQuery } from '@org/chat';
import { IdGenerator } from '@org/chore';
import { EmailSender } from '@org/email';
import { AddInvitationCommand, GetInvitationQuery, RemoveInvitationCommand } from '@org/invitation';
import { DeletedObjectives, IsMainObjectiveQuery, ObjectiveRepository, TaskRepository } from '@org/objective';
import { GetObjectiveTreeQuery } from '@org/objective/bff';
import { GetUserByEmailQuery } from '@org/user';
import { WorkflowStateStore } from '@org/workflow-runtime';

/**
 * Les ports que les modules métier attendent de l'infrastructure. Un module d'adaptateurs (Supabase,
 * Gemini, Firestore, OpenFGA en production ; doublures en mémoire dans les tests) fournit chacun d'eux :
 * c'est le seul endroit où les abstractions du domaine rencontrent une implémentation.
 */
export const PORTS = [
  IdGenerator,
  ObjectiveRepository,
  TaskRepository,
  IsMainObjectiveQuery,
  DeletedObjectives,
  GetObjectiveTreeQuery,
  GetUserByEmailQuery,
  AddInvitationCommand,
  GetInvitationQuery,
  RemoveInvitationCommand,
  AuthProvider,
  Authorization,
  EmailSender,
  GetConversationsQuery,
  AddMessageCommand,
  InteractiveAIProvider,
  WorkflowStateStore,
  AkariRuleSource,
  AkariUsageJournal,
  Clock,
] as const;

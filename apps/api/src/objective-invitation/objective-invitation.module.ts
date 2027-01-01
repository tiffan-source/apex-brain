import type { OnApplicationShutdown, OnModuleInit } from '@nestjs/common';
import { Inject, Module } from '@nestjs/common';
import { Authorization } from '@org/authorization';
import { IdGenerator } from '@org/chore';
import { EmailSender } from '@org/email';
import { EventPublisher } from '@org/event-bus';
import { AddInvitationCommand, GetInvitationQuery, RemoveInvitationCommand } from '@org/invitation';
import { IsMainObjectiveQuery } from '@org/objective';
import type { ObjectiveInvitationWorkflowDependencies } from '@org/objective-invitation';
import {
  CollaborationService,
  EmailService,
  InvitationService,
  ObjectiveInvitationWorkflow,
  ObjectiveService,
  UserService,
} from '@org/objective-invitation';
import { GetUserByEmailQuery } from '@org/user';
import { WorkflowStateStore } from '@org/workflow-runtime';
import { nestWorkflowLogger } from '../workflows/nest-workflow-logger';
import { InvitationController } from './invitation.controller';
import { ObjectiveInvitationController } from './objective-invitation.controller';
import { ObjectiveInvitationEventHandlers } from './objective-invitation.event-handlers';

/** À quelle fréquence libérer la mémoire des invitations qui attendent une réponse. */
const EVICTION_INTERVAL_MS = 5 * 60_000;

/** Inviter sur un objectif, accepter, refuser, annuler (docs/adr/0016) : le workflow, construit avec ses dépendances. */
@Module({
  controllers: [ObjectiveInvitationController, InvitationController],
  providers: [
    ObjectiveInvitationEventHandlers,
    {
      provide: ObjectiveService,
      useFactory: (isMainObjective: IsMainObjectiveQuery) => new ObjectiveService(isMainObjective),
      inject: [IsMainObjectiveQuery],
    },
    {
      provide: UserService,
      useFactory: (getUserByEmail: GetUserByEmailQuery) => new UserService(getUserByEmail),
      inject: [GetUserByEmailQuery],
    },
    {
      provide: InvitationService,
      useFactory: (
        addInvitation: AddInvitationCommand,
        getInvitation: GetInvitationQuery,
        removeInvitation: RemoveInvitationCommand,
      ) => new InvitationService(addInvitation, getInvitation, removeInvitation),
      inject: [AddInvitationCommand, GetInvitationQuery, RemoveInvitationCommand],
    },
    {
      provide: CollaborationService,
      useFactory: (authorization: Authorization) => new CollaborationService(authorization),
      inject: [Authorization],
    },
    {
      provide: EmailService,
      useFactory: (emailSender: EmailSender) => new EmailService(emailSender),
      inject: [EmailSender],
    },
    {
      provide: ObjectiveInvitationWorkflow,
      useFactory: (
        objectiveService: ObjectiveService,
        userService: UserService,
        invitationService: InvitationService,
        collaborationService: CollaborationService,
        emailService: EmailService,
        idGenerator: IdGenerator,
        workflowStates: ObjectiveInvitationWorkflowDependencies['workflowStates'],
        eventPublisher: EventPublisher,
      ) =>
        new ObjectiveInvitationWorkflow({
          objectiveService,
          userService,
          invitationService,
          collaborationService,
          emailService,
          idGenerator,
          workflowStates,
          eventPublisher,
          runtimeOptions: { logger: nestWorkflowLogger('ObjectiveInvitation') },
        }),
      inject: [
        ObjectiveService,
        UserService,
        InvitationService,
        CollaborationService,
        EmailService,
        IdGenerator,
        WorkflowStateStore,
        EventPublisher,
      ],
    },
  ],
})
export class ObjectiveInvitationModule implements OnModuleInit, OnApplicationShutdown {
  private evictionTimer?: NodeJS.Timeout;

  constructor(@Inject(ObjectiveInvitationWorkflow) private readonly workflow: ObjectiveInvitationWorkflow) {}

  /** Une invitation peut attendre des semaines : elle n'a pas à rester en mémoire. */
  onModuleInit(): void {
    this.evictionTimer = setInterval(() => void this.workflow.evictIdle(), EVICTION_INTERVAL_MS);
    this.evictionTimer.unref();
  }

  async onApplicationShutdown(): Promise<void> {
    clearInterval(this.evictionTimer);
    await this.workflow.shutdown();
  }
}

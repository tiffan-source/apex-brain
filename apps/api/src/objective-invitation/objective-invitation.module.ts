import type { OnApplicationShutdown } from '@nestjs/common';
import { Inject, Module } from '@nestjs/common';
import { Authorization } from '@org/authorization';
import { IdGenerator } from '@org/chore';
import { EventPublisher } from '@org/event-bus';
import { AddInvitationCommand, GetInvitationQuery, RemoveInvitationCommand } from '@org/invitation';
import { IsMainObjectiveQuery } from '@org/objective';
import type {
  AcceptObjectiveInvitationWorkflowDependencies,
  InviteToObjectiveWorkflowDependencies,
} from '@org/objective-invitation';
import {
  AcceptObjectiveInvitationWorkflow,
  CollaborationService,
  InvitationService,
  InviteToObjectiveWorkflow,
  ObjectiveService,
  UserService,
} from '@org/objective-invitation';
import { GetUserByEmailQuery } from '@org/user';
import { WorkflowStateStore } from '@org/workflow-runtime';
import { nestWorkflowLogger } from '../workflows/nest-workflow-logger';
import { InvitationController } from './invitation.controller';
import { ObjectiveInvitationController } from './objective-invitation.controller';
import { ObjectiveInvitationEventHandlers } from './objective-invitation.event-handlers';

/** Inviter sur un objectif, et accepter (docs/adr/0016) : les deux workflows, construits avec leurs dépendances. */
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
      provide: InviteToObjectiveWorkflow,
      useFactory: (
        objectiveService: ObjectiveService,
        userService: UserService,
        invitationService: InvitationService,
        idGenerator: IdGenerator,
        workflowStates: InviteToObjectiveWorkflowDependencies['workflowStates'],
        eventPublisher: EventPublisher,
      ) =>
        new InviteToObjectiveWorkflow({
          objectiveService,
          userService,
          invitationService,
          idGenerator,
          workflowStates,
          eventPublisher,
          runtimeOptions: { logger: nestWorkflowLogger('ObjectiveInvitation') },
        }),
      inject: [
        ObjectiveService,
        UserService,
        InvitationService,
        IdGenerator,
        WorkflowStateStore,
        EventPublisher,
      ],
    },
    {
      provide: AcceptObjectiveInvitationWorkflow,
      useFactory: (
        invitationService: InvitationService,
        userService: UserService,
        objectiveService: ObjectiveService,
        collaborationService: CollaborationService,
        idGenerator: IdGenerator,
        workflowStates: AcceptObjectiveInvitationWorkflowDependencies['workflowStates'],
        eventPublisher: EventPublisher,
      ) =>
        new AcceptObjectiveInvitationWorkflow({
          invitationService,
          userService,
          objectiveService,
          collaborationService,
          idGenerator,
          workflowStates,
          eventPublisher,
          runtimeOptions: { logger: nestWorkflowLogger('ObjectiveInvitationAcceptance') },
        }),
      inject: [
        InvitationService,
        UserService,
        ObjectiveService,
        CollaborationService,
        IdGenerator,
        WorkflowStateStore,
        EventPublisher,
      ],
    },
  ],
})
export class ObjectiveInvitationModule implements OnApplicationShutdown {
  constructor(
    @Inject(InviteToObjectiveWorkflow) private readonly invite: InviteToObjectiveWorkflow,
    @Inject(AcceptObjectiveInvitationWorkflow) private readonly accept: AcceptObjectiveInvitationWorkflow,
  ) {}

  /** Pas d'éviction à programmer, à la différence de l'assistant : une demande finie quitte seule la mémoire. */
  async onApplicationShutdown(): Promise<void> {
    await Promise.all([this.invite.shutdown(), this.accept.shutdown()]);
  }
}

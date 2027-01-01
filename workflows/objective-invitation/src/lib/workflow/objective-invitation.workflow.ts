import { IdGenerator, Result, runWithResult } from '@org/chore';
import type { EventPublisher } from '@org/event-bus';
import type { WorkflowAnnouncement, WorkflowInstance, WorkflowRuntimeOptions } from '@org/workflow-runtime';
import { ApplicationWorkflow, WorkflowRuntime, WorkflowStateStore } from '@org/workflow-runtime';
import { InvitationNotFoundError } from '../errors/invitation-not-found.error';
import {
  OBJECTIVE_INVITATION_EVENTS,
  OBJECTIVE_INVITATION_WORKFLOW,
  ObjectiveInvitationEvent,
} from '../events/objective-invitation-events';
import { toFailure } from './failure';
import {
  AnswerGesture,
  AnswerRequest,
  getMachine,
  InvitationAnnouncement,
  InvitationContext,
  InvitationMachine,
  InvitationRequest,
  MachineDependencies,
} from './machine';

/** Tout ce dont le workflow a besoin. De chaque service, il ne connaît que le protocole. */
export type ObjectiveInvitationWorkflowDependencies = MachineDependencies & {
  /** Les ids de la demande, de l'invitation et de l'événement. */
  idGenerator: IdGenerator;
  /** Où l'état de chaque instance est gardé. */
  workflowStates: WorkflowStateStore<InvitationContext>;
  runtimeOptions?: WorkflowRuntimeOptions;
  /** Où il publie l'issue d'une demande. */
  eventPublisher: EventPublisher;
};

/** La réponse d'une personne à une invitation. */
export type InvitationAnswerInput = { userId: string; invitationId: string };

/** Les événements qui donnent l'issue de chaque réponse. */
const ANSWER_EVENTS = {
  accept: {
    succeeded: OBJECTIVE_INVITATION_EVENTS.acceptSucceeded,
    failed: OBJECTIVE_INVITATION_EVENTS.acceptFailed,
  },
  decline: {
    succeeded: OBJECTIVE_INVITATION_EVENTS.declineSucceeded,
    failed: OBJECTIVE_INVITATION_EVENTS.declineFailed,
  },
  cancel: {
    succeeded: OBJECTIVE_INVITATION_EVENTS.cancelSucceeded,
    failed: OBJECTIVE_INVITATION_EVENTS.cancelFailed,
  },
} as const;

/**
 * Le stockage des états est commun à tous les workflows, et l'id d'une réponse vient de l'URL : sans ce préfixe,
 * répondre à « l'invitation » qui porte l'id d'un objectif ouvrirait l'état de son assistant.
 */
const keyOf = (invitationId: string): string =>
  `${OBJECTIVE_INVITATION_WORKFLOW}:${encodeURIComponent(invitationId)}`;

/**
 * Le workflow de l'invitation sur un objectif (docs/adr/0016) : une instance par invitation, qui naît avec elle,
 * attend la réponse de l'invité, et finit quand il accepte ou refuse, ou quand le propriétaire annule. Il relie
 * les domaines objectif, personne et invitation, qui ne se connaissent pas, et porte les règles qui les traversent.
 *
 * Chaque geste prend la demande et rend son id, sans en attendre la fin : l'issue arrive par un événement
 * (`ObjectiveInvitationEvent`). Que la personne ait le droit d'inviter, ou d'annuler, se vérifie avant, à l'entrée de l'API ; que
 * l'invitation soit adressée à qui y répond est une étape de la machine, OpenFGA ne connaissant pas les invitations.
 *
 * L'instance suit l'invitation, mais c'est la table qui fait foi : si son état stocké manque, elle se rebâtit.
 */
export class ObjectiveInvitationWorkflow extends ApplicationWorkflow<
  InvitationMachine,
  ObjectiveInvitationWorkflowDependencies
> {
  protected buildRuntime(): WorkflowRuntime<InvitationMachine> {
    const {
      objectiveService,
      userService,
      invitationService,
      collaborationService,
      emailService,
      workflowStates,
      runtimeOptions,
    } = this.deps;

    return new WorkflowRuntime(
      {
        name: OBJECTIVE_INVITATION_WORKFLOW,
        machine: getMachine({
          objectiveService,
          userService,
          invitationService,
          collaborationService,
          emailService,
        }),
        onAnnouncement: (announcement) => this.publishOutcome(announcement),
      },
      workflowStates,
      runtimeOptions,
    );
  }

  /** Prendre une demande d'invitation : une nouvelle invitation, et son instance. */
  invite(
    input: Omit<InvitationRequest, 'requestId' | 'invitationId'>,
  ): Promise<Result<{ requestId: string }>> {
    return runWithResult(
      async () => {
        const requestId = this.deps.idGenerator.generateId();
        const invitationId = this.deps.idGenerator.generateId();
        const instance = await this.runtime.obtain(keyOf(invitationId), { create: true });

        instance?.actor.send({
          type: 'invitation.request',
          request: { ...input, requestId, invitationId },
        });
        return { requestId };
      },
      [],
      'Failed to take the invitation request',
    );
  }

  /** Prendre l'acceptation de l'invité, qui deviendra collaborateur avec le droit proposé. */
  accept(input: InvitationAnswerInput): Promise<Result<{ requestId: string }>> {
    return this.answer({ gesture: 'accept' }, input);
  }

  /** Prendre le refus de l'invité : l'invitation disparaîtra, sans rien lui donner. */
  decline(input: InvitationAnswerInput): Promise<Result<{ requestId: string }>> {
    return this.answer({ gesture: 'decline' }, input);
  }

  /**
   * Prendre l'annulation : l'invitation disparaîtra, si elle porte bien sur cet objectif. Que la personne puisse
   * annuler sur celui-ci se vérifie avant, à l'entrée de l'API.
   */
  cancel({
    objectiveId,
    ...input
  }: InvitationAnswerInput & { objectiveId: string }): Promise<Result<{ requestId: string }>> {
    return this.answer({ gesture: 'cancel', fromObjectiveId: objectiveId }, input);
  }

  private answer(
    gesture: AnswerGesture,
    { userId, invitationId }: InvitationAnswerInput,
  ): Promise<Result<{ requestId: string }>> {
    return runWithResult(
      async () => {
        const answer: AnswerRequest = {
          ...gesture,
          requestId: this.deps.idGenerator.generateId(),
          userId,
        };
        const instance = await this.findInstance(invitationId);

        // Une instance peut finir juste après avoir été rendue : elle n'entendrait plus la réponse.
        if (instance?.actor.getSnapshot().status === 'active') {
          instance.actor.send({ type: 'answer.request', invitationId, answer });
        } else {
          const failure = toFailure(new InvitationNotFoundError(invitationId));
          await this.deps.eventPublisher.publish(
            this.toEvent({ type: 'failed', ...answer, ...failure }, { invitationId, objectiveId: '' }),
          );
        }

        return { requestId: answer.requestId };
      },
      [],
      'Failed to take the answer to the invitation',
    );
  }

  /**
   * L'instance d'une invitation qui attend ; `null` si l'invitation n'existe pas, ou plus. Un état qui manque se
   * rebâtit, mais seulement pour une invitation qui est dans la table : un id inventé ne crée aucune instance.
   */
  private async findInstance(invitationId: string): Promise<WorkflowInstance<InvitationMachine> | null> {
    const key = keyOf(invitationId);
    const instance = await this.runtime.obtain(key, { create: false });
    if (instance) return instance;

    const isPending = (await this.deps.invitationService.findInvitation(invitationId)) !== null;
    return isPending ? this.runtime.obtain(key, { create: true }) : null;
  }

  private publishOutcome({ fact, snapshot }: WorkflowAnnouncement<InvitationMachine>): Promise<void> {
    return this.deps.eventPublisher.publish(this.toEvent(fact, snapshot.context));
  }

  private toEvent(
    fact: InvitationAnnouncement,
    { invitationId, objectiveId }: Pick<InvitationContext, 'invitationId' | 'objectiveId'>,
  ): ObjectiveInvitationEvent {
    const id = this.deps.idGenerator.generateId();
    const { requestId, userId, gesture } = fact;

    if (gesture === 'invite') {
      const request = { requestId, userId, objectiveId };
      return fact.type === 'succeeded'
        ? { id, type: OBJECTIVE_INVITATION_EVENTS.succeeded, payload: { ...request, invitationId } }
        : {
            id,
            type: OBJECTIVE_INVITATION_EVENTS.failed,
            payload: { ...request, code: fact.code, message: fact.message },
          };
    }

    const answer = { requestId, userId, invitationId };
    return fact.type === 'succeeded'
      ? { id, type: ANSWER_EVENTS[gesture].succeeded, payload: { ...answer, objectiveId } }
      : {
          id,
          type: ANSWER_EVENTS[gesture].failed,
          payload: { ...answer, code: fact.code, message: fact.message },
        };
  }
}

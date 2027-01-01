import { assign, emit, enqueueActions, fromPromise, setup } from 'xstate';
import { AlreadyCollaboratorError } from '../errors/already-collaborator.error';
import { AlreadyInvitedError } from '../errors/already-invited.error';
import { CannotInviteYourselfError } from '../errors/cannot-invite-yourself.error';
import { InvitationNotFoundError } from '../errors/invitation-not-found.error';
import { ObjectiveNotFoundError } from '../errors/objective-not-found.error';
import {
  CollaboratorInput,
  ICollaborationActor,
  IEmailActor,
  IInvitationActor,
  InviteToJoinInput,
  InviteToObjectiveInput,
  IObjectiveActor,
  IUserActor,
  PendingInvitation,
} from './actors.protocols';
import { Failure, toFailure } from './failure';

export type MachineDependencies = {
  /** L'objectif existe-t-il toujours ? */
  objectiveService: IObjectiveActor;
  /** À qui est l'adresse invitée ? */
  userService: IUserActor;
  /** Faire l'invitation, la relire, l'effacer. */
  invitationService: IInvitationActor;
  /** L'invité collabore-t-il déjà ? En faire un collaborateur. */
  collaborationService: ICollaborationActor;
  /** Écrire à une adresse sans compte. */
  emailService: IEmailActor;
};

/** Qui demande, et sous quel id l'issue sera annoncée. */
type Requester = { requestId: string; userId: string };

/** Une demande d'invitation, telle que la machine la reçoit. */
export type InvitationRequest = Requester & InviteToObjectiveInput;

/**
 * Ce qui met fin à l'attente : l'invité accepte ou refuse, ou le propriétaire annule, depuis un objectif qui doit
 * être celui de l'invitation.
 */
export type AnswerGesture =
  { gesture: 'accept' | 'decline' } | { gesture: 'cancel'; fromObjectiveId: string };

/** Une réponse, telle que la machine la reçoit. */
export type AnswerRequest = Requester & AnswerGesture;

export type InvitationContext = InviteToObjectiveInput & {
  /** La demande en cours, ou la dernière traitée. */
  gesture: 'invite' | AnswerRequest['gesture'];
  requestId: string;
  userId: string;
  /** L'objectif depuis lequel on annule ; ne vaut que pour ce geste. */
  fromObjectiveId: string;
  /** L'adresse invitée a un compte confirmé : son titulaire verra l'invitation dans l'application, sans e-mail. */
  hasAccount: boolean;
  /** Les réponses reçues pendant une autre étape : elles passent l'une après l'autre. */
  answers: AnswerRequest[];
  /** La collaboration est enregistrée, mais l'invitation n'a pas encore pu s'effacer : il est trop tard pour refuser ou annuler. */
  collaborating: boolean;
};

/**
 * Les faits que la machine annonce ; le workflow en fait ses événements. Chacun porte sa demande : quand il est
 * remis, le contexte peut déjà parler de la réponse suivante.
 */
export type InvitationAnnouncement = Requester & { gesture: InvitationContext['gesture'] } & (
    { type: 'succeeded' } | ({ type: 'failed' } & Failure)
  );

const requestOf = ({ gesture, requestId, userId }: InvitationContext) => ({ gesture, requestId, userId });

/**
 * La vie d'une invitation sur un objectif : une instance par invitation, de la demande à la réponse.
 *
 *     inviter : vérifier l'objectif ─► vérifier le destinataire ─► vérifier qu'il ne collabore pas ─► enregistrer
 *                      └──────────────────────┴─────────────────────────────┴──────► rejetée ◄────────────┤
 *                                     (sans compte confirmé) écrire à l'adresse invitée ◄─────────────────┤
 *                                                                       │ ┌───────────────────────────────┘
 *                                                                       ▼ ▼
 *        ┌───────────── refus ou panne ────────────────────► en attente d'une réponse
 *        │                                                              │
 *     répondre : trouver l'invitation ─► vérifier le destinataire  ◄────┘
 *                  accepter ─► vérifier l'objectif ─► ajouter le collaborateur ─► revérifier l'objectif ─► effacer ─► acceptée
 *                  refuser  ──────────────────────────────────────────────────► effacer ─► refusée
 *     annuler  : trouver l'invitation, sur cet objectif ─────────────────────────► effacer ─► annulée
 *
 * La table des invitations fait foi, pas cette machine : chaque réponse commence par y relire l'invitation. Une
 * instance neuve (son état stocké manque, ou ne se relit plus) peut donc recevoir une réponse aussitôt.
 *
 * Le collaborateur s'ajoute avant que l'invitation s'efface : une panne entre les deux laisse l'invitation, et
 * répondre de nouveau termine le geste. L'ordre inverse pourrait la perdre sans rien donner en échange.
 */
export const getMachine = (deps: MachineDependencies) =>
  setup({
    types: {
      context: {} as InvitationContext,
      events: {} as
        | { type: 'invitation.request'; request: InvitationRequest }
        | { type: 'answer.request'; invitationId: string; answer: AnswerRequest },
      emitted: {} as InvitationAnnouncement,
    },
    actors: {
      checkObjective: fromPromise<void, { objectiveId: string }>(async ({ input: { objectiveId } }) => {
        // OpenFGA a déjà dit que la personne peut inviter ; mais l'objectif a pu être supprimé depuis.
        if (!(await deps.objectiveService.isMainObjective(objectiveId))) {
          throw new ObjectiveNotFoundError(objectiveId);
        }
      }),
      checkNotOneself: fromPromise<void, InvitationContext>(async ({ input: { recipient, userId } }) => {
        // Une adresse sans compte s'invite aussi : son titulaire pourra s'inscrire.
        if ((await deps.userService.findUserIdByEmail(recipient)) === userId) {
          throw new CannotInviteYourselfError();
        }
      }),
      checkNotCollaborator: fromPromise<{ hasAccount: boolean }, InvitationContext>(
        async ({ input: { recipient, objectiveId } }) => {
          // Sans compte, on ne collabore à rien.
          const userId = await deps.userService.findUserIdByEmail(recipient);
          if (userId !== null && (await deps.collaborationService.isCollaborator(userId, objectiveId))) {
            throw new AlreadyCollaboratorError(objectiveId);
          }
          return { hasAccount: userId !== null };
        },
      ),
      invite: fromPromise<void, InviteToObjectiveInput>(async ({ input }) => {
        const result = await deps.invitationService.invite(input);
        if (result === 'alreadyInvited') throw new AlreadyInvitedError(input.objectiveId);
        // Supprimé depuis `checkObjective` : l'écriture l'a vu, et n'a rien laissé.
        if (result === 'objectiveNotFound') throw new ObjectiveNotFoundError(input.objectiveId);
      }),
      inviteToJoin: fromPromise<void, InviteToJoinInput>(({ input }) =>
        deps.emailService.inviteToJoin(input),
      ),
      findInvitation: fromPromise<PendingInvitation | null, { invitationId: string }>(
        ({ input: { invitationId } }) => deps.invitationService.findInvitation(invitationId),
      ),
      checkInvitee: fromPromise<void, InvitationContext>(
        async ({ input: { recipient, userId, invitationId } }) => {
          if ((await deps.userService.findUserIdByEmail(recipient)) !== userId) {
            throw new InvitationNotFoundError(invitationId);
          }
        },
      ),
      checkSharedObjective: fromPromise<void, InvitationContext>(
        async ({ input: { objectiveId, invitationId } }) => {
          // Supprimer un objectif efface ses invitations ; celle-ci a pu être lue juste avant.
          if (!(await deps.objectiveService.isMainObjective(objectiveId))) {
            throw new InvitationNotFoundError(invitationId);
          }
        },
      ),
      addCollaborator: fromPromise<void, CollaboratorInput>(({ input }) =>
        deps.collaborationService.addCollaborator(input),
      ),
      withdrawCollaborator: fromPromise<void, CollaboratorInput>(({ input }) =>
        deps.collaborationService.withdrawCollaborator(input),
      ),
      removeInvitation: fromPromise<void, { invitationId: string }>(({ input: { invitationId } }) =>
        deps.invitationService.removeInvitation(invitationId),
      ),
    },
    guards: {
      hasAnswer: ({ context }) => context.answers.length > 0,
      isDecline: ({ context }) => context.gesture === 'decline',
      isCancel: ({ context }) => context.gesture === 'cancel',
      comesTooLate: ({ context }) => context.gesture !== 'accept' && context.collaborating,
    },
    actions: {
      takeNextAnswer: assign(({ context: { answers } }) => ({ ...answers[0], answers: answers.slice(1) })),
      announceSuccess: emit(({ context }) => ({ type: 'succeeded' as const, ...requestOf(context) })),
      announceFailure: emit(({ context }, failure: Failure) => ({
        type: 'failed' as const,
        ...requestOf(context),
        ...failure,
      })),
      /** L'invitation n'attend plus : les réponses encore en file reçoivent leur issue avant que l'instance finisse. */
      refuseRemainingAnswers: enqueueActions(({ context, enqueue }) => {
        const failure = toFailure(new InvitationNotFoundError(context.invitationId));
        for (const answer of context.answers) enqueue.emit({ type: 'failed', ...answer, ...failure });
        enqueue.assign({ answers: [] });
      }),
    },
  }).createMachine({
    id: 'objective-invitation',
    initial: 'waitingForRequest',
    context: {
      gesture: 'invite',
      requestId: '',
      userId: '',
      fromObjectiveId: '',
      hasAccount: false,
      invitationId: '',
      objectiveId: '',
      recipient: '',
      right: 'read',
      answers: [],
      collaborating: false,
    },
    on: {
      'answer.request': {
        actions: assign(({ context, event }) => ({
          invitationId: event.invitationId,
          answers: [...context.answers, event.answer],
        })),
      },
    },
    states: {
      waitingForRequest: {
        always: { guard: 'hasAnswer', target: 'answering', actions: 'takeNextAnswer' },
        on: {
          'invitation.request': { target: 'inviting', actions: assign(({ event }) => event.request) },
        },
      },
      inviting: {
        initial: 'checkingObjective',
        states: {
          checkingObjective: {
            invoke: {
              src: 'checkObjective',
              input: ({ context }) => context,
              onDone: 'checkingRecipient',
              onError: {
                target: '#rejected',
                actions: { type: 'announceFailure', params: ({ event }) => toFailure(event.error) },
              },
            },
          },
          checkingRecipient: {
            invoke: {
              src: 'checkNotOneself',
              input: ({ context }) => context,
              onDone: 'checkingCollaboration',
              onError: {
                target: '#rejected',
                actions: { type: 'announceFailure', params: ({ event }) => toFailure(event.error) },
              },
            },
          },
          checkingCollaboration: {
            invoke: {
              src: 'checkNotCollaborator',
              input: ({ context }) => context,
              onDone: { target: 'recording', actions: assign(({ event }) => event.output) },
              onError: {
                target: '#rejected',
                actions: { type: 'announceFailure', params: ({ event }) => toFailure(event.error) },
              },
            },
          },
          recording: {
            invoke: {
              src: 'invite',
              input: ({ context: { invitationId, objectiveId, recipient, right } }) => ({
                invitationId,
                objectiveId,
                recipient,
                right,
              }),
              onDone: [
                {
                  guard: ({ context }) => context.hasAccount,
                  target: '#awaitingAnswer',
                  actions: 'announceSuccess',
                },
                { target: 'emailing' },
              ],
              onError: [
                {
                  guard: ({ event }) =>
                    event.error instanceof AlreadyInvitedError ||
                    event.error instanceof ObjectiveNotFoundError,
                  target: '#rejected',
                  actions: { type: 'announceFailure', params: ({ event }) => toFailure(event.error) },
                },
                {
                  // Une panne ne dit pas si l'invitation s'est écrite. Finir ici la rendrait impossible à
                  // accepter si elle l'est : l'instance attend, et la table répondra.
                  target: '#awaitingAnswer',
                  actions: { type: 'announceFailure', params: ({ event }) => toFailure(event.error) },
                },
              ],
            },
          },
          emailing: {
            invoke: {
              src: 'inviteToJoin',
              input: ({ context: { invitationId, recipient } }) => ({ invitationId, recipient }),
              onDone: { target: '#awaitingAnswer', actions: 'announceSuccess' },
              onError: {
                // L'invitation, elle, est enregistrée : elle attend, et peut s'annuler.
                target: '#awaitingAnswer',
                actions: { type: 'announceFailure', params: ({ event }) => toFailure(event.error) },
              },
            },
          },
        },
      },
      awaitingAnswer: {
        id: 'awaitingAnswer',
        always: { guard: 'hasAnswer', target: 'answering', actions: 'takeNextAnswer' },
      },
      answering: {
        initial: 'findingInvitation',
        states: {
          findingInvitation: {
            invoke: {
              src: 'findInvitation',
              input: ({ context }) => context,
              onDone: [
                {
                  guard: ({ event }) => event.output === null,
                  target: '#closed',
                  actions: {
                    type: 'announceFailure',
                    params: ({ context }) => toFailure(new InvitationNotFoundError(context.invitationId)),
                  },
                },
                {
                  // OpenFGA a dit que la personne peut annuler sur l'objectif de sa demande, pas sur un autre.
                  guard: ({ context, event }) =>
                    context.gesture === 'cancel' && event.output?.objectiveId !== context.fromObjectiveId,
                  target: '#awaitingAnswer',
                  actions: {
                    type: 'announceFailure',
                    params: ({ context }) => toFailure(new InvitationNotFoundError(context.invitationId)),
                  },
                },
                {
                  guard: 'isCancel',
                  target: 'removingInvitation',
                  actions: assign(({ event }) => event.output ?? {}),
                },
                { target: 'checkingInvitee', actions: assign(({ event }) => event.output ?? {}) },
              ],
              onError: {
                target: '#awaitingAnswer',
                actions: { type: 'announceFailure', params: ({ event }) => toFailure(event.error) },
              },
            },
          },
          checkingInvitee: {
            invoke: {
              src: 'checkInvitee',
              input: ({ context }) => context,
              onDone: [{ guard: 'isDecline', target: 'removingInvitation' }, { target: 'checkingObjective' }],
              onError: {
                target: '#awaitingAnswer',
                actions: { type: 'announceFailure', params: ({ event }) => toFailure(event.error) },
              },
            },
          },
          checkingObjective: {
            invoke: {
              src: 'checkSharedObjective',
              input: ({ context }) => context,
              onDone: 'addingCollaborator',
              onError: {
                target: '#awaitingAnswer',
                actions: { type: 'announceFailure', params: ({ event }) => toFailure(event.error) },
              },
            },
          },
          addingCollaborator: {
            invoke: {
              src: 'addCollaborator',
              input: ({ context: { userId, objectiveId, right } }) => ({ userId, objectiveId, right }),
              onDone: { target: 'confirmingObjective', actions: assign({ collaborating: true }) },
              onError: {
                target: '#awaitingAnswer',
                actions: { type: 'announceFailure', params: ({ event }) => toFailure(event.error) },
              },
            },
          },
          /**
           * Supprimer un objectif efface ses relations. Celle-ci a pu s'écrire juste après : l'objectif se vérifie donc
           * encore une fois, l'écriture faite.
           */
          confirmingObjective: {
            invoke: {
              src: 'checkSharedObjective',
              input: ({ context }) => context,
              onDone: 'removingInvitation',
              onError: [
                {
                  guard: ({ event }) => event.error instanceof InvitationNotFoundError,
                  target: 'withdrawingCollaborator',
                },
                {
                  target: '#awaitingAnswer',
                  actions: { type: 'announceFailure', params: ({ event }) => toFailure(event.error) },
                },
              ],
            },
          },
          withdrawingCollaborator: {
            invoke: {
              src: 'withdrawCollaborator',
              input: ({ context: { userId, objectiveId, right } }) => ({ userId, objectiveId, right }),
              // L'invitation est partie avec l'objectif : plus personne n'a de réponse à y donner.
              onDone: {
                target: '#closed',
                actions: {
                  type: 'announceFailure',
                  params: ({ context }) => toFailure(new InvitationNotFoundError(context.invitationId)),
                },
              },
              onError: {
                target: '#awaitingAnswer',
                actions: { type: 'announceFailure', params: ({ event }) => toFailure(event.error) },
              },
            },
          },
          removingInvitation: {
            invoke: {
              src: 'removeInvitation',
              input: ({ context }) => context,
              onDone: [
                {
                  // Une acceptation était allée jusqu'à la collaboration : elle est finie, et l'emporte.
                  guard: 'comesTooLate',
                  target: '#closed',
                  actions: {
                    type: 'announceFailure',
                    params: ({ context }) => toFailure(new InvitationNotFoundError(context.invitationId)),
                  },
                },
                { guard: 'isDecline', target: '#declined', actions: 'announceSuccess' },
                { guard: 'isCancel', target: '#cancelled', actions: 'announceSuccess' },
                { target: '#accepted', actions: 'announceSuccess' },
              ],
              onError: {
                target: '#awaitingAnswer',
                actions: { type: 'announceFailure', params: ({ event }) => toFailure(event.error) },
              },
            },
          },
        },
      },
      /** L'invitation n'a pas été faite. */
      rejected: { id: 'rejected', type: 'final', entry: 'refuseRemainingAnswers' },
      accepted: { id: 'accepted', type: 'final', entry: 'refuseRemainingAnswers' },
      declined: { id: 'declined', type: 'final', entry: 'refuseRemainingAnswers' },
      cancelled: { id: 'cancelled', type: 'final', entry: 'refuseRemainingAnswers' },
      /** L'invitation n'existe plus, sans que cette réponse y soit pour quelque chose. */
      closed: { id: 'closed', type: 'final', entry: 'refuseRemainingAnswers' },
    },
  });

export type InvitationMachine = ReturnType<typeof getMachine>;

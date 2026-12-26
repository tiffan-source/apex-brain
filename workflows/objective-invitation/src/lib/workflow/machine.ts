import { CoreError, ResultError, UNKNOWN_ERROR } from '@org/chore';
import { assign, emit, fromPromise, setup } from 'xstate';
import { AlreadyInvitedError } from '../errors/already-invited.error';
import { CannotInviteYourselfError } from '../errors/cannot-invite-yourself.error';
import { ObjectiveNotFoundError } from '../errors/objective-not-found.error';
import { IInvitationActor, InviteToObjectiveInput, IObjectiveActor, IUserActor } from './actors.protocols';

export type MachineDependencies = {
  /** L'objectif existe-t-il toujours ? */
  objectiveService: IObjectiveActor;
  /** À qui est l'adresse invitée ? */
  userService: IUserActor;
  /** Faire l'invitation. */
  invitationService: IInvitationActor;
};

/** Une demande d'invitation, telle que la machine la reçoit. */
export type InvitationRequest = InviteToObjectiveInput & { userId: string };

export type InvitationContext = InvitationRequest & { error: Pick<ResultError, 'code' | 'message'> | null };

/** Les faits que la machine annonce ; le workflow en fait ses événements. */
export type InvitationAnnouncement =
  { type: 'succeeded'; invitationId: string } | { type: 'failed'; code: string; message: string };

const toError = (error: unknown): InvitationContext['error'] => ({
  code: error instanceof CoreError ? error.code : UNKNOWN_ERROR,
  message: error instanceof Error ? error.message : String(error),
});

/**
 * Inviter sur un objectif : une instance par demande, qui va d'un trait jusqu'à son issue.
 *
 *     attente ─► vérifier l'objectif ─► vérifier le destinataire ─► inviter ─► invitée
 *                       └─────────────────────────┴────────────────────┴─────► échec
 */
export const getMachine = (deps: MachineDependencies) =>
  setup({
    types: {
      context: {} as InvitationContext,
      events: {} as { type: 'invitation.request'; request: InvitationRequest },
      emitted: {} as InvitationAnnouncement,
    },
    actors: {
      checkObjective: fromPromise<void, InvitationRequest>(async ({ input: { objectiveId, userId } }) => {
        // OpenFGA a déjà dit que la personne peut inviter ; mais supprimer un objectif n'y efface pas encore
        // sa relation. Un objectif supprimé ne se partage plus.
        if (!(await deps.objectiveService.isMainObjective(objectiveId, userId))) {
          throw new ObjectiveNotFoundError(objectiveId);
        }
      }),
      checkRecipient: fromPromise<void, InvitationRequest>(async ({ input: { recipient, userId } }) => {
        // Une adresse sans compte s'invite aussi : son titulaire pourra s'inscrire.
        if ((await deps.userService.findUserIdByEmail(recipient)) === userId) {
          throw new CannotInviteYourselfError();
        }
      }),
      invite: fromPromise<void, InviteToObjectiveInput>(async ({ input }) => {
        const { alreadyInvited } = await deps.invitationService.invite(input);
        if (alreadyInvited) throw new AlreadyInvitedError(input.objectiveId);
      }),
    },
    actions: {
      announceSuccess: emit(({ context }) => ({
        type: 'succeeded' as const,
        invitationId: context.invitationId,
      })),
      announceFailure: emit(({ context }) => ({
        type: 'failed' as const,
        code: context.error?.code ?? UNKNOWN_ERROR,
        message: context.error?.message ?? '',
      })),
    },
  }).createMachine({
    id: 'objective-invitation',
    initial: 'waitingForRequest',
    context: {
      userId: '',
      objectiveId: '',
      invitationId: '',
      recipient: '',
      right: 'read',
      error: null,
    },
    states: {
      waitingForRequest: {
        on: {
          'invitation.request': {
            target: 'checkingObjective',
            actions: assign(({ event }) => event.request),
          },
        },
      },
      checkingObjective: {
        invoke: {
          src: 'checkObjective',
          input: ({ context }) => context,
          onDone: 'checkingRecipient',
          onError: { target: 'failed', actions: assign({ error: ({ event }) => toError(event.error) }) },
        },
      },
      checkingRecipient: {
        invoke: {
          src: 'checkRecipient',
          input: ({ context }) => context,
          onDone: 'inviting',
          onError: { target: 'failed', actions: assign({ error: ({ event }) => toError(event.error) }) },
        },
      },
      inviting: {
        invoke: {
          src: 'invite',
          input: ({ context: { invitationId, objectiveId, recipient, right } }) => ({
            invitationId,
            objectiveId,
            recipient,
            right,
          }),
          onDone: 'invited',
          onError: { target: 'failed', actions: assign({ error: ({ event }) => toError(event.error) }) },
        },
      },
      invited: { type: 'final', entry: 'announceSuccess' },
      failed: { type: 'final', entry: 'announceFailure' },
    },
  });

export type InvitationMachine = ReturnType<typeof getMachine>;

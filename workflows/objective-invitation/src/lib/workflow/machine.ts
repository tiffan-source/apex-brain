import { Result, ResultError, UNKNOWN_ERROR } from '@org/chore';
import { assign, emit, fromPromise, setup } from 'xstate';
import { IInvitationActor, InviteToObjectiveInput, IObjectiveActor } from './actors.protocols';

export type MachineDependencies = {
  /** L'objectif existe-t-il toujours ? */
  objectiveService: IObjectiveActor;
  /** Faire l'invitation. */
  invitationService: IInvitationActor;
};

/** Une demande d'invitation, telle que la machine la reçoit. */
export type InvitationRequest = InviteToObjectiveInput & { userId: string };

export type InvitationContext = InvitationRequest & { error: Pick<ResultError, 'code' | 'message'> | null };

/** Les faits que la machine annonce ; le workflow en fait ses événements. */
export type InvitationAnnouncement =
  { type: 'succeeded'; invitationId: string } | { type: 'failed'; code: string; message: string };

/** Un refus du métier, qui passe par `onError` comme une panne en gardant son code. */
class RefusedError extends Error {
  constructor(
    readonly code: string,
    message: string,
  ) {
    super(message);
  }
}

function orThrow(result: Result<unknown>): void {
  if (!result.success) throw new RefusedError(result.error.code, result.error.message);
}

const toError = (error: unknown): InvitationContext['error'] => ({
  code: error instanceof RefusedError ? error.code : UNKNOWN_ERROR,
  message: error instanceof Error ? error.message : String(error),
});

/**
 * Inviter sur un objectif : une instance par demande, qui va d'un trait jusqu'à son issue.
 *
 *     attente ─► vérifier l'objectif ─► inviter ─► invitée
 *                       └──────────────────┴─────► échec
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
          throw new RefusedError('OBJECTIVE_NOT_FOUND', `Objective with ID ${objectiveId} not found`);
        }
      }),
      invite: fromPromise<void, InviteToObjectiveInput>(async ({ input }) =>
        orThrow(await deps.invitationService.invite(input)),
      ),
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
      inviter: '',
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
          onDone: 'inviting',
          onError: { target: 'failed', actions: assign({ error: ({ event }) => toError(event.error) }) },
        },
      },
      inviting: {
        invoke: {
          src: 'invite',
          input: ({ context: { invitationId, objectiveId, recipient, inviter, right } }) => ({
            invitationId,
            objectiveId,
            recipient,
            inviter,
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

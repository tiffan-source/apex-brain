import { UNKNOWN_ERROR } from '@org/chore';
import { assign, emit, fromPromise, setup } from 'xstate';
import { InvitationNotFoundError } from '../errors/invitation-not-found.error';
import {
  AddCollaboratorInput,
  ICollaborationActor,
  IInvitationActor,
  IObjectiveActor,
  IUserActor,
  PendingInvitation,
} from './actors.protocols';
import { Failure, toFailure } from './failure';

export type AcceptanceMachineDependencies = {
  /** Retrouver l'invitation, puis l'effacer. */
  invitationService: IInvitationActor;
  /** À qui est l'adresse invitée ? */
  userService: IUserActor;
  /** L'objectif existe-t-il toujours ? */
  objectiveService: IObjectiveActor;
  /** Faire de la personne une collaboratrice. */
  collaborationService: ICollaborationActor;
};

/** Une demande d'acceptation, telle que la machine la reçoit. */
export type AcceptanceRequest = { userId: string; invitationId: string };

export type AcceptanceContext = AcceptanceRequest & PendingInvitation & { error: Failure | null };

/** Les faits que la machine annonce ; le workflow en fait ses événements. */
export type AcceptanceAnnouncement =
  { type: 'succeeded'; objectiveId: string } | { type: 'failed'; code: string; message: string };

/**
 * Accepter une invitation sur un objectif : une instance par demande, qui va d'un trait jusqu'à son issue.
 *
 *     attente ─► trouver l'invitation ─► vérifier le destinataire ─► vérifier l'objectif
 *                                ─► ajouter le collaborateur ─► effacer l'invitation ─► acceptée
 *
 * Chaque étape qui échoue mène à l'échec. Le collaborateur s'ajoute avant que l'invitation s'efface : une panne
 * entre les deux laisse l'invitation, et accepter de nouveau termine le geste. L'ordre inverse pourrait perdre
 * l'invitation sans rien donner en échange.
 */
export const getAcceptanceMachine = (deps: AcceptanceMachineDependencies) =>
  setup({
    types: {
      context: {} as AcceptanceContext,
      events: {} as { type: 'acceptance.request'; request: AcceptanceRequest },
      emitted: {} as AcceptanceAnnouncement,
    },
    actors: {
      findInvitation: fromPromise<PendingInvitation, AcceptanceRequest>(
        async ({ input: { invitationId } }) => {
          const invitation = await deps.invitationService.findInvitation(invitationId);
          if (!invitation) throw new InvitationNotFoundError(invitationId);
          return invitation;
        },
      ),
      checkRecipient: fromPromise<void, AcceptanceContext>(
        async ({ input: { recipient, userId, invitationId } }) => {
          if ((await deps.userService.findUserIdByEmail(recipient)) !== userId) {
            throw new InvitationNotFoundError(invitationId);
          }
        },
      ),
      checkObjective: fromPromise<void, AcceptanceContext>(
        async ({ input: { objectiveId, invitationId } }) => {
          // Supprimer un objectif n'efface pas encore ses invitations.
          if (!(await deps.objectiveService.isMainObjective(objectiveId))) {
            throw new InvitationNotFoundError(invitationId);
          }
        },
      ),
      addCollaborator: fromPromise<void, AddCollaboratorInput>(({ input }) =>
        deps.collaborationService.addCollaborator(input),
      ),
      removeInvitation: fromPromise<void, AcceptanceRequest>(({ input: { invitationId } }) =>
        deps.invitationService.removeInvitation(invitationId),
      ),
    },
    actions: {
      announceSuccess: emit(({ context }) => ({
        type: 'succeeded' as const,
        objectiveId: context.objectiveId,
      })),
      announceFailure: emit(({ context }) => ({
        type: 'failed' as const,
        code: context.error?.code ?? UNKNOWN_ERROR,
        message: context.error?.message ?? '',
      })),
    },
  }).createMachine({
    id: 'objective-invitation-acceptance',
    initial: 'waitingForRequest',
    context: { userId: '', invitationId: '', objectiveId: '', recipient: '', right: 'read', error: null },
    states: {
      waitingForRequest: {
        on: {
          'acceptance.request': {
            target: 'findingInvitation',
            actions: assign(({ event }) => event.request),
          },
        },
      },
      findingInvitation: {
        invoke: {
          src: 'findInvitation',
          input: ({ context }) => context,
          onDone: { target: 'checkingRecipient', actions: assign(({ event }) => event.output) },
          onError: { target: 'failed', actions: assign({ error: ({ event }) => toFailure(event.error) }) },
        },
      },
      checkingRecipient: {
        invoke: {
          src: 'checkRecipient',
          input: ({ context }) => context,
          onDone: 'checkingObjective',
          onError: { target: 'failed', actions: assign({ error: ({ event }) => toFailure(event.error) }) },
        },
      },
      checkingObjective: {
        invoke: {
          src: 'checkObjective',
          input: ({ context }) => context,
          onDone: 'addingCollaborator',
          onError: { target: 'failed', actions: assign({ error: ({ event }) => toFailure(event.error) }) },
        },
      },
      addingCollaborator: {
        invoke: {
          src: 'addCollaborator',
          input: ({ context: { userId, objectiveId, right } }) => ({ userId, objectiveId, right }),
          onDone: 'removingInvitation',
          onError: { target: 'failed', actions: assign({ error: ({ event }) => toFailure(event.error) }) },
        },
      },
      removingInvitation: {
        invoke: {
          src: 'removeInvitation',
          input: ({ context }) => context,
          onDone: 'accepted',
          onError: { target: 'failed', actions: assign({ error: ({ event }) => toFailure(event.error) }) },
        },
      },
      accepted: { type: 'final', entry: 'announceSuccess' },
      failed: { type: 'final', entry: 'announceFailure' },
    },
  });

export type AcceptanceMachine = ReturnType<typeof getAcceptanceMachine>;

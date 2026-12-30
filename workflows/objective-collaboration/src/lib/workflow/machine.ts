import { assign, emit, fromPromise, setup } from 'xstate';
import { CollaboratorNotFoundError } from '../errors/collaborator-not-found.error';
import { OwnerCannotLeaveError } from '../errors/owner-cannot-leave.error';
import { Collaboration, ICollaborationActor } from './actors.protocols';
import { Failure, toFailure } from './failure';

export type MachineDependencies = {
  /** L'objectif est-il à cette personne, y collabore-t-elle ? Mettre fin à sa collaboration. */
  collaborationService: ICollaborationActor;
};

/** Les deux gestes qui mettent fin à une collaboration : le propriétaire retire la personne, ou elle quitte. */
export type CollaborationGesture = 'remove' | 'leave';

/** Une demande, telle que la machine la reçoit : qui la fait, et sous quel id l'issue sera annoncée. */
export type CollaborationRequest = Collaboration & { requestId: string; userId: string };

export type CollaborationContext = CollaborationRequest & { gesture: CollaborationGesture };

/** Les faits que la machine annonce ; le workflow en fait ses événements. */
export type CollaborationAnnouncement = { type: 'succeeded' } | ({ type: 'failed' } & Failure);

/**
 * La fin d'une collaboration : une instance par demande.
 *
 *     attendre la demande ─ retirer ───────────────────────► vérifier la collaboration ─► y mettre fin ─► finie
 *                         └ quitter ─► refuser au propriétaire ─┘
 *
 * Chaque étape peut mener à l'échec.
 */
export const getMachine = (deps: MachineDependencies) =>
  setup({
    types: {
      context: {} as CollaborationContext,
      events: {} as { type: CollaborationGesture; request: CollaborationRequest },
      emitted: {} as CollaborationAnnouncement,
    },
    actors: {
      refuseOwner: fromPromise<void, CollaborationRequest>(async ({ input }) => {
        if (await deps.collaborationService.isOwner(input)) {
          throw new OwnerCannotLeaveError(input.objectiveId);
        }
      }),
      checkCollaborator: fromPromise<void, Collaboration>(async ({ input }) => {
        if (!(await deps.collaborationService.isCollaborator(input))) {
          throw new CollaboratorNotFoundError(input.collaboratorId, input.objectiveId);
        }
      }),
      endCollaboration: fromPromise<void, Collaboration>(({ input }) =>
        deps.collaborationService.endCollaboration(input),
      ),
    },
    actions: {
      takeRequest: assign(({ event }) => ({ ...event.request, gesture: event.type })),
      announceSuccess: emit({ type: 'succeeded' }),
      announceFailure: emit((_, failure: Failure) => ({ type: 'failed' as const, ...failure })),
    },
  }).createMachine({
    id: 'objective-collaboration',
    initial: 'waitingForRequest',
    // Des valeurs d'attente : la demande, que l'instance reçoit aussitôt créée, les remplace toutes.
    context: { gesture: 'remove', requestId: '', userId: '', objectiveId: '', collaboratorId: '' },
    states: {
      waitingForRequest: {
        on: {
          remove: { target: 'checkingCollaborator', actions: 'takeRequest' },
          leave: { target: 'refusingOwner', actions: 'takeRequest' },
        },
      },
      refusingOwner: {
        invoke: {
          src: 'refuseOwner',
          input: ({ context }) => context,
          onDone: 'checkingCollaborator',
          onError: {
            target: 'failed',
            actions: { type: 'announceFailure', params: ({ event }) => toFailure(event.error) },
          },
        },
      },
      checkingCollaborator: {
        invoke: {
          src: 'checkCollaborator',
          input: ({ context }) => context,
          onDone: 'endingCollaboration',
          onError: {
            target: 'failed',
            actions: { type: 'announceFailure', params: ({ event }) => toFailure(event.error) },
          },
        },
      },
      endingCollaboration: {
        invoke: {
          src: 'endCollaboration',
          input: ({ context }) => context,
          onDone: { target: 'ended', actions: 'announceSuccess' },
          onError: {
            target: 'failed',
            actions: { type: 'announceFailure', params: ({ event }) => toFailure(event.error) },
          },
        },
      },
      ended: { type: 'final' },
      failed: { type: 'final' },
    },
  });

export type CollaborationMachine = ReturnType<typeof getMachine>;

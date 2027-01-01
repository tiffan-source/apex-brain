import { assign, emit, fromPromise, setup } from 'xstate';
import { CollaboratorNotFoundError } from '../errors/collaborator-not-found.error';
import { OwnerCannotLeaveError } from '../errors/owner-cannot-leave.error';
import { Collaboration, CollaboratorRight, ICollaborationActor } from './actors.protocols';
import { Failure, toFailure } from './failure';

export type MachineDependencies = {
  /** L'objectif est-il à cette personne, y collabore-t-elle ? Mettre fin à sa collaboration, ou changer son droit. */
  collaborationService: ICollaborationActor;
};

/**
 * Le propriétaire retire la personne, ou elle quitte : la collaboration finit. Ou le propriétaire change son droit.
 */
export type CollaborationGesture = 'remove' | 'leave' | 'changeRight';

/** Une demande, telle que la machine la reçoit : qui la fait, et sous quel id l'issue sera annoncée. */
export type CollaborationRequest = Collaboration & { requestId: string; userId: string };

/** Une demande de changement de droit : la même, avec le droit voulu. */
export type RightChangeRequest = CollaborationRequest & { right: CollaboratorRight };

/** `right` ne sert qu'à un changement de droit. */
export type CollaborationContext = RightChangeRequest & { gesture: CollaborationGesture };

/** Les faits que la machine annonce ; le workflow en fait ses événements. */
export type CollaborationAnnouncement = { type: 'succeeded' } | ({ type: 'failed' } & Failure);

/**
 * La fin d'une collaboration, ou le changement de son droit : une instance par demande.
 *
 *     attendre la demande ─ retirer ───────────────────────► vérifier la collaboration ─► y mettre fin ─► finie
 *                         ├ quitter ─► refuser au propriétaire ─┘
 *                         └ changer le droit ─► remplacer le droit ─► changé
 *
 * Chaque étape peut mener à l'échec.
 *
 * Changer le droit n'a pas d'étape de vérification à part : entre les deux, un retrait pourrait passer, et la
 * personne retirée redeviendrait collaboratrice. C'est le changement lui-même qui dit si elle collabore.
 */
export const getMachine = (deps: MachineDependencies) =>
  setup({
    types: {
      context: {} as CollaborationContext,
      events: {} as
        | { type: 'remove' | 'leave'; request: CollaborationRequest }
        | { type: 'changeRight'; request: RightChangeRequest },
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
      changeRight: fromPromise<void, RightChangeRequest>(async ({ input }) => {
        const { objectiveId, collaboratorId, right } = input;
        if (!(await deps.collaborationService.changeRight({ objectiveId, collaboratorId }, right))) {
          throw new CollaboratorNotFoundError(collaboratorId, objectiveId);
        }
      }),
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
    context: {
      gesture: 'remove',
      requestId: '',
      userId: '',
      objectiveId: '',
      collaboratorId: '',
      right: 'read',
    },
    states: {
      waitingForRequest: {
        on: {
          remove: { target: 'checkingCollaborator', actions: 'takeRequest' },
          leave: { target: 'refusingOwner', actions: 'takeRequest' },
          changeRight: { target: 'changingRight', actions: 'takeRequest' },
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
      changingRight: {
        invoke: {
          src: 'changeRight',
          input: ({ context }) => context,
          onDone: { target: 'rightChanged', actions: 'announceSuccess' },
          onError: {
            target: 'failed',
            actions: { type: 'announceFailure', params: ({ event }) => toFailure(event.error) },
          },
        },
      },
      ended: { type: 'final' },
      rightChanged: { type: 'final' },
      failed: { type: 'final' },
    },
  });

export type CollaborationMachine = ReturnType<typeof getMachine>;

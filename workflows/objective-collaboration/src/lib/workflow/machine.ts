import { assign, emit, fromPromise, setup } from 'xstate';
import { CollaboratorNotFoundError } from '../errors/collaborator-not-found.error';
import { Collaboration, ICollaborationActor } from './actors.protocols';
import { Failure, toFailure } from './failure';

export type MachineDependencies = {
  /** Cette personne collabore-t-elle ? Mettre fin à sa collaboration. */
  collaborationService: ICollaborationActor;
};

/** Une demande de retrait, telle que la machine la reçoit : qui retire, et sous quel id l'issue sera annoncée. */
export type RemovalRequest = Collaboration & { requestId: string; userId: string };

export type CollaborationContext = RemovalRequest;

/** Les faits que la machine annonce ; le workflow en fait ses événements. */
export type CollaborationAnnouncement = { type: 'succeeded' } | ({ type: 'failed' } & Failure);

/**
 * Le retrait d'un collaborateur : une instance par demande.
 *
 *     attendre la demande ─► vérifier la collaboration ─► y mettre fin ─► retiré
 *                                        └─────────────────────┴────────► échec
 */
export const getMachine = (deps: MachineDependencies) =>
  setup({
    types: {
      context: {} as CollaborationContext,
      events: {} as { type: 'removal.request'; request: RemovalRequest },
      emitted: {} as CollaborationAnnouncement,
    },
    actors: {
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
      announceSuccess: emit({ type: 'succeeded' }),
      announceFailure: emit((_, failure: Failure) => ({ type: 'failed' as const, ...failure })),
    },
  }).createMachine({
    id: 'objective-collaboration',
    initial: 'waitingForRequest',
    context: { requestId: '', userId: '', objectiveId: '', collaboratorId: '' },
    states: {
      waitingForRequest: {
        on: {
          'removal.request': {
            target: 'checkingCollaborator',
            actions: assign(({ event }) => event.request),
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
          onDone: { target: 'removed', actions: 'announceSuccess' },
          onError: {
            target: 'failed',
            actions: { type: 'announceFailure', params: ({ event }) => toFailure(event.error) },
          },
        },
      },
      removed: { type: 'final' },
      failed: { type: 'final' },
    },
  });

export type CollaborationMachine = ReturnType<typeof getMachine>;

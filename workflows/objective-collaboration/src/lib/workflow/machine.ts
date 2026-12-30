import { assign, emit, fromPromise, setup } from 'xstate';
import { CollaboratorNotFoundError } from '../errors/collaborator-not-found.error';
import { Collaboration, CollaboratorRight, ICollaborationActor } from './actors.protocols';
import { Failure, toFailure } from './failure';

export type MachineDependencies = {
  /** Cette personne collabore-t-elle ? Mettre fin à sa collaboration, ou changer son droit. */
  collaborationService: ICollaborationActor;
};

/** Une demande de retrait, telle que la machine la reçoit : qui retire, et sous quel id l'issue sera annoncée. */
export type RemovalRequest = Collaboration & { requestId: string; userId: string };

/** Une demande de changement de droit : la même, avec le droit voulu. */
export type RightChangeRequest = RemovalRequest & { right: CollaboratorRight };

/** `right` ne sert qu'à un changement de droit. */
export type CollaborationContext = RightChangeRequest;

/** Les faits que la machine annonce ; le workflow en fait ses événements. */
export type CollaborationAnnouncement =
  | { type: 'remove.succeeded' }
  | ({ type: 'remove.failed' } & Failure)
  | { type: 'changeRight.succeeded' }
  | ({ type: 'changeRight.failed' } & Failure);

/**
 * Le retrait d'un collaborateur, ou le changement de son droit : une instance par demande.
 *
 *     attendre la demande ─► vérifier la collaboration ─► y mettre fin ─► retiré
 *              │                         └─────────────────────┴────────► échec
 *              └───────────► changer le droit ──────────────────────────► changé, ou échec
 *
 * Changer le droit n'a pas d'étape de vérification à part : entre les deux, un retrait pourrait passer, et la
 * personne retirée redeviendrait collaboratrice. C'est le changement lui-même qui dit si elle collabore.
 */
export const getMachine = (deps: MachineDependencies) =>
  setup({
    types: {
      context: {} as CollaborationContext,
      events: {} as
        | { type: 'removal.request'; request: RemovalRequest }
        | { type: 'rightChange.request'; request: RightChangeRequest },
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
      changeRight: fromPromise<void, Collaboration & { right: CollaboratorRight }>(
        async ({ input: { right, ...collaboration } }) => {
          if (!(await deps.collaborationService.changeRight(collaboration, right))) {
            throw new CollaboratorNotFoundError(collaboration.collaboratorId, collaboration.objectiveId);
          }
        },
      ),
    },
    actions: {
      announceRemoval: emit({ type: 'remove.succeeded' }),
      announceRemovalFailure: emit((_, failure: Failure) => ({ type: 'remove.failed' as const, ...failure })),
      announceRightChange: emit({ type: 'changeRight.succeeded' }),
      announceRightChangeFailure: emit((_, failure: Failure) => ({
        type: 'changeRight.failed' as const,
        ...failure,
      })),
    },
  }).createMachine({
    id: 'objective-collaboration',
    initial: 'waitingForRequest',
    context: { requestId: '', userId: '', objectiveId: '', collaboratorId: '', right: 'read' },
    states: {
      waitingForRequest: {
        on: {
          'removal.request': {
            target: 'checkingCollaborator',
            actions: assign(({ event }) => event.request),
          },
          'rightChange.request': {
            target: 'changingRight',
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
            actions: { type: 'announceRemovalFailure', params: ({ event }) => toFailure(event.error) },
          },
        },
      },
      endingCollaboration: {
        invoke: {
          src: 'endCollaboration',
          input: ({ context }) => context,
          onDone: { target: 'removed', actions: 'announceRemoval' },
          onError: {
            target: 'failed',
            actions: { type: 'announceRemovalFailure', params: ({ event }) => toFailure(event.error) },
          },
        },
      },
      changingRight: {
        invoke: {
          src: 'changeRight',
          input: ({ context: { objectiveId, collaboratorId, right } }) => ({
            objectiveId,
            collaboratorId,
            right,
          }),
          onDone: { target: 'rightChanged', actions: 'announceRightChange' },
          onError: {
            target: 'failed',
            actions: { type: 'announceRightChangeFailure', params: ({ event }) => toFailure(event.error) },
          },
        },
      },
      removed: { type: 'final' },
      rightChanged: { type: 'final' },
      failed: { type: 'final' },
    },
  });

export type CollaborationMachine = ReturnType<typeof getMachine>;

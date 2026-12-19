import { IdGenerator } from '@org/chore';
import {
  AlreadyCollaboratorError,
  AlreadyInvitedError,
  CannotInviteYourselfError,
  CollaborationRepository,
  CollaborationRight,
  normalizeEmail,
} from '@org/collaboration';
import { ObjectiveNotFoundError, ObjectiveRepository } from '@org/objective';
import { assign, fromPromise, setup } from 'xstate';
import { FailToSendInvitationError } from '../errors/fail-to-send-invitation.error';
import { NotAMainObjectiveError } from '../errors/not-a-main-objective.error';
import {
  INVITATION_AWAITING_REQUEST,
  INVITATION_INVITED,
  INVITATION_NOT_INVITED,
  InvitationContext,
  InviteCollaboratorInput,
  RecordedInvitation,
} from '../model/invitation.model';
import {
  AccountLookup,
  ComposedEmail,
  EmailSender,
  InvitationEmailComposer,
  InvitationEmailContent,
  OutgoingEmail,
} from './actors.protocols';

/** Ce que la machine appelle pendant une invitation. De chaque service, elle ne connaît que le port. */
export type MachineDependencies = {
  /** Les objectifs : celui que la personne veut partager. */
  objectives: ObjectiveRepository;
  /** Les invitations et les collaborations : ce qui existe sur l'objectif, enregistrer, défaire. */
  collaborations: CollaborationRepository;
  /** Les comptes : celui qui porte l'adresse invitée, s'il y en a un. */
  accounts: AccountLookup;
  /** La rédaction de l'e-mail d'invitation. */
  emailComposer: InvitationEmailComposer;
  /** L'envoi d'un e-mail déjà rédigé. */
  emailSender: EmailSender;
  /** L'id de l'invitation à enregistrer. */
  idGenerator: IdGenerator;
};

export type InvitationEvent = { type: 'invitation.requested'; request: InviteCollaboratorInput };

/** Celui à qui est l'arbre, et ce qu'il y vise. */
type Target = { objectiveId: string; ownerId: string };

export function initialInvitationContext(): InvitationContext {
  return {
    objectiveId: '',
    ownerId: '',
    invitedBy: { name: '', email: '' },
    inviteeEmail: '',
    right: 'read',
    objectiveTitle: '',
    writtenEmail: null,
    invitation: null,
    failure: undefined,
  };
}

/**
 * La machine d'une invitation : une instance par invitation, qui finit avec elle.
 *
 * Dans l'ordre : l'objectif doit être à la personne et être principal ; l'adresse ne doit être ni la
 * sienne, ni déjà invitée sur cet objectif, ni celle d'un collaborateur. Si aucun compte n'a l'adresse, un
 * e-mail l'invite à rejoindre Apex : il est rédigé avant l'enregistrement (un modèle introuvable ou mal
 * saisi n'enregistre rien) et envoyé après ; s'il ne part pas, l'invitation est défaite. Un compte existant
 * ne reçoit pas d'e-mail : il voit l'invitation dans l'application.
 *
 * Toute étape a un `onError` : une erreur arrête l'invitation (`NotInvited`), et le workflow la lit dans
 * `failure`. Une étape lève l'erreur qui dit son refus, celle du domaine qu'elle interroge
 * (`OBJECTIVE_NOT_FOUND` de l'objectif, `ALREADY_INVITED` de la collaboration…) ou la sienne
 * (`NOT_A_MAIN_OBJECTIVE`) ; toute autre erreur est une panne.
 */
export const getMachine = (deps: MachineDependencies) =>
  setup({
    types: {
      context: {} as InvitationContext,
      events: {} as InvitationEvent,
    },
    actors: {
      /**
       * L'objectif à partager, lu dans le domaine objectif. Pour toute autre personne que son propriétaire,
       * collaborateur compris, il est introuvable : rien ne lui dit qu'il existe. Un pas n'est pas un
       * objectif : son id est introuvable aussi.
       */
      findObjective: fromPromise<{ title: string }, Target>(async ({ input }) => {
        const objective = await deps.objectives.findById(input.objectiveId, input.ownerId);

        if (!objective) {
          throw new ObjectiveNotFoundError(input.objectiveId);
        }
        // Ce qui se partage est un objectif principal, avec tout son arbre : jamais une étape seule. La
        // règle est à ce geste : la collaboration ne sait pas ce qu'est une étape.
        if (!objective.isMainObjective) {
          throw new NotAMainObjectiveError(input.objectiveId);
        }

        return { title: objective.title };
      }),

      /** L'adresse peut-elle être invitée, et un compte la porte-t-il ? */
      checkInvitee: fromPromise<
        { hasAccount: boolean },
        Target & { inviteeEmail: string; inviterEmail: string }
      >(async ({ input }) => {
        const { objectiveId, ownerId, inviteeEmail } = input;

        if (normalizeEmail(input.inviterEmail) === inviteeEmail) {
          throw new CannotInviteYourselfError();
        }

        if (await deps.collaborations.findInvitationByEmail(objectiveId, inviteeEmail, ownerId)) {
          throw new AlreadyInvitedError(objectiveId);
        }

        const accountId = await deps.accounts.findIdByEmail(inviteeEmail);
        if (accountId && (await deps.collaborations.findCollaboration(objectiveId, accountId))) {
          throw new AlreadyCollaboratorError(objectiveId);
        }

        return { hasAccount: accountId !== null };
      }),

      /** L'e-mail de l'invité sans compte, rédigé d'après le modèle réglé hors du code. */
      writeEmail: fromPromise<ComposedEmail, InvitationEmailContent>(({ input }) =>
        deps.emailComposer.compose(input),
      ),

      /** Personne ne devient collaborateur ici : il faut que l'invité accepte. */
      recordInvitation: fromPromise<
        RecordedInvitation,
        Target & { inviteeEmail: string; right: CollaborationRight }
      >(async ({ input }) => {
        const invitation = await deps.collaborations.insertInvitation(
          {
            id: deps.idGenerator.generateId(),
            objectiveId: input.objectiveId,
            email: input.inviteeEmail,
            right: input.right,
          },
          input.ownerId,
        );

        // L'objectif a été effacé depuis la première étape : la collaboration n'a rien enregistré.
        if (!invitation) {
          throw new ObjectiveNotFoundError(input.objectiveId);
        }

        return {
          id: invitation.id,
          objectiveId: invitation.objectiveId,
          email: invitation.email,
          right: invitation.right,
          createdAt: invitation.createdAt.toISOString(),
        };
      }),

      sendEmail: fromPromise<void, OutgoingEmail>(({ input }) => deps.emailSender.send(input)),

      withdrawInvitation: fromPromise<void, Target & { invitationId: string }>(async ({ input }) => {
        await deps.collaborations.deleteInvitation(input.invitationId, input.objectiveId, input.ownerId);
      }),
    },
  }).createMachine({
    id: 'collaborationInvitation',
    context: initialInvitationContext(),
    initial: INVITATION_AWAITING_REQUEST,
    states: {
      [INVITATION_AWAITING_REQUEST]: {
        on: {
          'invitation.requested': {
            target: 'FindingObjective',
            actions: assign(({ event }) => ({
              objectiveId: event.request.objectiveId,
              ownerId: event.request.ownerId,
              invitedBy: event.request.invitedBy,
              // Deux écritures d'une même adresse sont la même adresse.
              inviteeEmail: normalizeEmail(event.request.email),
              right: event.request.right,
            })),
          },
        },
      },

      FindingObjective: {
        invoke: {
          src: 'findObjective',
          id: 'objectives',
          input: ({ context }) => ({ objectiveId: context.objectiveId, ownerId: context.ownerId }),
          onDone: {
            target: 'CheckingInvitee',
            actions: assign({ objectiveTitle: ({ event }) => event.output.title }),
          },
          onError: {
            target: INVITATION_NOT_INVITED,
            actions: assign({ failure: ({ event }) => event.error }),
          },
        },
      },

      CheckingInvitee: {
        invoke: {
          src: 'checkInvitee',
          id: 'invitee',
          input: ({ context }) => ({
            objectiveId: context.objectiveId,
            ownerId: context.ownerId,
            inviteeEmail: context.inviteeEmail,
            inviterEmail: context.invitedBy.email,
          }),
          onDone: [
            // Un compte existant ne reçoit pas d'e-mail : il verra l'invitation dans l'application.
            { target: 'RecordingInvitation', guard: ({ event }) => event.output.hasAccount },
            { target: 'WritingEmail' },
          ],
          onError: {
            target: INVITATION_NOT_INVITED,
            actions: assign({ failure: ({ event }) => event.error }),
          },
        },
      },

      WritingEmail: {
        description: 'Before the invitation is recorded: a missing or mistyped template records nothing',
        invoke: {
          src: 'writeEmail',
          id: 'emailComposer',
          input: ({ context }) => ({
            invitedBy: { name: context.invitedBy.name, email: context.invitedBy.email },
            objectiveTitle: context.objectiveTitle,
          }),
          onDone: {
            target: 'RecordingInvitation',
            actions: assign({ writtenEmail: ({ event }) => event.output }),
          },
          onError: {
            target: INVITATION_NOT_INVITED,
            actions: assign({ failure: ({ event }) => event.error }),
          },
        },
      },

      RecordingInvitation: {
        invoke: {
          src: 'recordInvitation',
          id: 'collaborations',
          input: ({ context }) => ({
            objectiveId: context.objectiveId,
            ownerId: context.ownerId,
            inviteeEmail: context.inviteeEmail,
            right: context.right,
          }),
          onDone: [
            {
              target: 'SendingEmail',
              guard: ({ context }) => context.writtenEmail !== null,
              actions: assign({ invitation: ({ event }) => event.output }),
            },
            {
              target: INVITATION_INVITED,
              actions: assign({ invitation: ({ event }) => event.output }),
            },
          ],
          onError: {
            target: INVITATION_NOT_INVITED,
            actions: assign({ failure: ({ event }) => event.error }),
          },
        },
      },

      SendingEmail: {
        invoke: {
          src: 'sendEmail',
          id: 'emailSender',
          input: ({ context }) => ({
            to: context.inviteeEmail,
            // Ici, un e-mail est forcément rédigé : on n'entre dans SendingEmail qu'avec lui.
            ...(context.writtenEmail as ComposedEmail),
          }),
          onDone: { target: INVITATION_INVITED },
          // Sans son e-mail, l'invité sans compte ne saurait rien de l'invitation : elle ne reste pas.
          onError: { target: 'WithdrawingInvitation' },
        },
      },

      WithdrawingInvitation: {
        invoke: {
          src: 'withdrawInvitation',
          id: 'collaborations',
          input: ({ context }) => ({
            // Ici, l'invitation est forcément enregistrée : c'est son e-mail qui n'est pas parti.
            invitationId: (context.invitation as RecordedInvitation).id,
            objectiveId: context.objectiveId,
            ownerId: context.ownerId,
          }),
          onDone: {
            target: INVITATION_NOT_INVITED,
            // La panne du service d'e-mail, son adaptateur la journalise : le geste ne rend qu'un code.
            actions: assign({ failure: () => new FailToSendInvitationError() }),
          },
          // L'invitation n'a pas pu être défaite : elle reste, et c'est cette panne-là que le geste rend.
          onError: {
            target: INVITATION_NOT_INVITED,
            actions: assign({ failure: ({ event }) => event.error }),
          },
        },
      },

      [INVITATION_INVITED]: { type: 'final' },

      [INVITATION_NOT_INVITED]: { type: 'final' },
    },
  });

export type InvitationMachine = ReturnType<typeof getMachine>;

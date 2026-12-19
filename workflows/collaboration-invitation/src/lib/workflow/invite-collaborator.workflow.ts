import { IdGenerator, Result, runWithResult } from '@org/chore';
import {
  AlreadyCollaboratorError,
  AlreadyInvitedError,
  CannotInviteYourselfError,
  CollaborationRepository,
  CollaborationRight,
} from '@org/collaboration';
import { ObjectiveNotFoundError, ObjectiveRepository } from '@org/objective';
import type { WorkflowInstance, WorkflowRuntimeOptions } from '@org/workflow-runtime';
import { ApplicationWorkflow, WorkflowRuntime, WorkflowStateStore } from '@org/workflow-runtime';
import { FailToSendInvitationError } from '../errors/fail-to-send-invitation.error';
import { NotAMainObjectiveError } from '../errors/not-a-main-objective.error';
import {
  COLLABORATION_INVITATION_WORKFLOW,
  INVITATION_INVITED,
  InvitationContext,
  InviteCollaboratorInput,
} from '../model/invitation.model';
import { AccountLookup, EmailSender, InvitationEmailComposer } from './actors.protocols';
import { getMachine, InvitationMachine } from './machine';

/** Tout ce dont le workflow a besoin pour fonctionner. De chaque service, il ne connaît que le port. */
export type InviteCollaboratorWorkflowDependencies = {
  // Ce que sa machine appelle pendant une invitation.

  /** Le domaine objectif : l'objectif que la personne veut partager. */
  objectives: ObjectiveRepository;
  /** Le domaine collaboration : les invitations et les collaborations de cet objectif. */
  collaborations: CollaborationRepository;
  /** Les comptes : celui qui porte l'adresse invitée, s'il y en a un. */
  accounts: AccountLookup;
  /** La rédaction de l'e-mail d'invitation, d'après un modèle réglé hors du code. */
  emailComposer: InvitationEmailComposer;
  /** L'envoi d'un e-mail déjà rédigé. */
  emailSender: EmailSender;
  /** L'id de l'invitation à enregistrer. */
  idGenerator: IdGenerator;

  // Ce qu'il faut à son runtime.

  /** Où l'état de chaque instance est gardé, le temps de l'invitation. */
  workflowStates: WorkflowStateStore<InvitationContext>;
  /** Les journaux, l'inspection XState. */
  runtimeOptions?: WorkflowRuntimeOptions;

  // Remplaçable dans les tests.

  /** La clé d'une instance : une par invitation. Défaut : un UUID. */
  newInstanceKey?: () => string;
};

/** Ce que rend l'invitation d'une adresse : l'invitation enregistrée, telle que le propriétaire la voit. */
export type InviteCollaboratorOutput = {
  id: string;
  objectiveId: string;
  /** En minuscules et sans espaces autour. */
  email: string;
  right: CollaborationRight;
  createdAt: Date;
};

/**
 * Le workflow « inviter un collaborateur ». Inviter n'est pas un cas d'usage de la collaboration : le geste
 * enchaîne ce que plusieurs domaines et services savent faire, dans un ordre, avec quelque chose à défaire
 * quand une étape échoue. Tout ce qui le fait fonctionner se lit dans cette classe et dans sa machine :
 *
 * - ce dont il a besoin : ses dépendances (`InviteCollaboratorWorkflowDependencies`), reçues à la
 *   construction et gardées dans `this.deps` : le domaine objectif (l'objectif à partager), le domaine
 *   collaboration (qui est déjà invité, qui collabore déjà ; enregistrer, défaire), et trois ports à lui
 *   (le compte d'une adresse, la rédaction de l'e-mail, son envoi) ;
 * - comment il est hébergé : `buildRuntime` bâtit sa machine et la confie à un runtime, une instance par
 *   invitation. Elle finit avec l'invitation, invitée ou non : le runtime efface alors son état ;
 * - son geste : `invite`, qui lance une instance, attend sa fin et rend son issue.
 *
 * Qui peut inviter se décide avant lui, à l'entrée de l'API (le rôle, la place sur l'arbre) : il ne
 * connaît ni rôles ni droits. Il vérifie seulement que l'objectif est à la personne, comme tout geste du
 * domaine.
 */
export class InviteCollaboratorWorkflow extends ApplicationWorkflow<
  InvitationMachine,
  InviteCollaboratorWorkflowDependencies
> {
  /**
   * Le runtime de l'invitation : sa machine, une instance par invitation.
   *
   * Appelée par le constructeur de la classe mère : elle ne lit que `this.deps` (voir
   * `ApplicationWorkflow.buildRuntime`).
   */
  protected buildRuntime(): WorkflowRuntime<InvitationMachine> {
    const { deps } = this;

    // La machine ne reçoit que ses acteurs : elle ne connaît ni le runtime, ni le stockage.
    const machine = getMachine({
      objectives: deps.objectives,
      collaborations: deps.collaborations,
      accounts: deps.accounts,
      emailComposer: deps.emailComposer,
      emailSender: deps.emailSender,
      idGenerator: deps.idGenerator,
    });

    return new WorkflowRuntime(
      { name: COLLABORATION_INVITATION_WORKFLOW, machine },
      deps.workflowStates,
      deps.runtimeOptions,
    );
  }

  /**
   * Inviter une adresse e-mail à collaborer à son objectif principal, avec un droit.
   *
   * Dans l'ordre : l'objectif doit être à la personne, être principal, et l'adresse ne doit être ni la
   * sienne, ni déjà invitée sur cet objectif, ni celle d'un collaborateur. L'invitation est alors
   * enregistrée. Si aucun compte n'a l'adresse, un e-mail l'invite à rejoindre Apex : il est rédigé
   * avant l'enregistrement (un modèle introuvable ou mal saisi n'enregistre rien et fait échouer le
   * geste) et envoyé après ; s'il ne part pas, l'invitation est défaite et le geste échoue. Un compte
   * existant ne reçoit pas d'e-mail : il voit l'invitation dans l'application.
   *
   * La réponse est la même que l'adresse ait un compte ou non : le geste ne sert pas à savoir qui est
   * inscrit. Personne ne devient collaborateur ici : il faut que l'invité accepte.
   *
   * Le geste attend la fin de l'invitation, e-mail compris. Seuls les refus listés ici sortent avec leur
   * code ; toute autre erreur d'une étape est une panne (`UNKNOWN_ERROR`).
   */
  invite(input: InviteCollaboratorInput): Promise<Result<InviteCollaboratorOutput>> {
    return runWithResult<InviteCollaboratorOutput>(
      async () => {
        // Une instance par invitation : deux invitations ne partagent rien, pas même une file d'attente.
        const key = this.deps.newInstanceKey?.() ?? crypto.randomUUID();
        const instance = (await this.runtime.obtain(key, { create: true })) as InvitationInstance;

        instance.actor.send({ type: 'invitation.requested', request: input });
        const { value, context } = await this.runtime.whenDone(key);

        if (value !== INVITATION_INVITED || !context.invitation) {
          throw context.failure;
        }

        const { invitation } = context;
        return {
          id: invitation.id,
          objectiveId: invitation.objectiveId,
          email: invitation.email,
          right: invitation.right,
          createdAt: new Date(invitation.createdAt),
        };
      },
      [
        ObjectiveNotFoundError,
        NotAMainObjectiveError,
        CannotInviteYourselfError,
        AlreadyInvitedError,
        AlreadyCollaboratorError,
        FailToSendInvitationError,
      ],
      'Failed to invite collaborator',
    );
  }
}

type InvitationInstance = WorkflowInstance<InvitationMachine>;

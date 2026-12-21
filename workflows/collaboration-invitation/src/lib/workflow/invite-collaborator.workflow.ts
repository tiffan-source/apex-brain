import { IdGenerator, Result, runWithResult } from '@org/chore';
import { CollaborationRepository } from '@org/collaboration';
import type { EventPublisher } from '@org/event-bus';
import { ObjectiveRepository } from '@org/objective';
import type { WorkflowAnnouncement, WorkflowInstance, WorkflowRuntimeOptions } from '@org/workflow-runtime';
import { ApplicationWorkflow, WorkflowRuntime, WorkflowStateStore } from '@org/workflow-runtime';
import { COLLABORATION_INVITATION_EVENTS, InvitationOutcomeEvent } from '../events/invitation-events';
import {
  COLLABORATION_INVITATION_WORKFLOW,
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

  /**
   * Où l'état de chaque instance est gardé, pendant l'invitation et après : celui d'une invitation terminée
   * y reste. Ce que dure cette trace dépend du stockage donné ici (en mémoire, elle s'arrête au redémarrage).
   */
  workflowStates: WorkflowStateStore<InvitationContext>;
  /** Les journaux, l'inspection XState. */
  runtimeOptions?: WorkflowRuntimeOptions;

  // Ce qu'il fait savoir au reste de l'application.

  /** Où il publie ses événements, sans savoir comment ils sont transportés ni qui les consomme. */
  eventPublisher: EventPublisher;

  // Remplaçables dans les tests.

  /** L'id d'une demande d'invitation : la clé de son instance. Défaut : un UUID. */
  newRequestId?: () => string;
  /** L'id d'un événement. Défaut : un UUID. */
  newEventId?: () => string;
};

/**
 * Ce que rend `invite` : la demande est prise en compte, rien de plus. Son issue n'est pas rendue ici : le
 * workflow la publie (`events/invitation-events.ts`).
 */
export type InviteCollaboratorOutput = {
  /** La demande d'invitation : la clé de son instance, que portent les événements de son issue. */
  requestId: string;
};

type InvitationInstance = WorkflowInstance<InvitationMachine>;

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
 *   demande d'invitation. Elle finit avec l'invitation, invitée ou non : elle quitte alors la mémoire, et
 *   son état final reste dans le stockage ;
 * - son geste : `invite`, qui déclenche une instance et rend la main. Il n'attend pas la fin de
 *   l'invitation ;
 * - ses événements : il fait de l'issue que sa machine annonce ses événements, typés (`toEvent`), et les
 *   publie lui-même (`publish`). C'est par eux que le reste de l'application apprend qu'une invitation a
 *   abouti ou non.
 *
 * Qui peut inviter se décide avant lui, à l'entrée de l'API (le rôle, la place sur l'arbre) : il ne
 * connaît ni rôles ni droits. Que l'objectif soit à la personne, sa machine le vérifie, comme tout geste du
 * domaine : c'est sa première étape.
 */
export class InviteCollaboratorWorkflow extends ApplicationWorkflow<
  InvitationMachine,
  InviteCollaboratorWorkflowDependencies
> {
  /**
   * Le runtime de l'invitation : sa machine et sa définition, une instance par demande.
   *
   * Appelée par le constructeur de la classe mère : elle ne lit que `this.deps` (voir
   * `ApplicationWorkflow.buildRuntime`).
   */
  protected buildRuntime(): WorkflowRuntime<InvitationMachine> {
    const { deps } = this;

    // La machine ne reçoit que ses acteurs : elle ne connaît ni le runtime, ni le stockage, ni où publier.
    const machine = getMachine({
      objectives: deps.objectives,
      collaborations: deps.collaborations,
      accounts: deps.accounts,
      emailComposer: deps.emailComposer,
      emailSender: deps.emailSender,
      idGenerator: deps.idGenerator,
    });

    return new WorkflowRuntime(
      {
        name: COLLABORATION_INVITATION_WORKFLOW,
        machine,
        // L'issue que la machine annonce devient un événement de l'invitation.
        onAnnouncement: (announcement) => this.publish(announcement),
      },
      deps.workflowStates,
      deps.runtimeOptions,
    );
  }

  /**
   * Demander l'invitation d'une adresse e-mail à collaborer à son objectif principal, avec un droit.
   *
   * Le geste déclenche et rend la main : il crée l'instance de cette demande, lui remet la demande, et
   * rend son id. L'invitation se déroule ensuite sans lui (`workflow/machine.ts`) : l'objectif doit être à
   * la personne et être principal, l'adresse ne doit être ni la sienne, ni déjà invitée, ni celle d'un
   * collaborateur ; l'invitation est alors enregistrée, et un e-mail part quand aucun compte n'a l'adresse.
   *
   * Un échec rendu ici veut dire que la demande n'a pas été prise en compte (le stockage des états ne
   * répond pas, par exemple) : aucune instance ne tourne. Un refus ou une panne de l'invitation elle-même
   * n'est jamais rendu ici : le workflow le publie, comme sa réussite.
   */
  invite(input: InviteCollaboratorInput): Promise<Result<InviteCollaboratorOutput>> {
    return runWithResult<InviteCollaboratorOutput>(
      async () => {
        // Une instance par demande, sous une clé neuve : deux invitations ne partagent rien, pas même une
        // file d'attente. Le runtime refuse la clé d'une instance terminée plutôt que de la relancer.
        const requestId = this.deps.newRequestId?.() ?? crypto.randomUUID();
        const instance = (await this.runtime.obtain(requestId, { create: true })) as InvitationInstance;

        instance.actor.send({ type: 'invitation.requested', request: input });
        return { requestId };
      },
      [],
      'Failed to take the invitation request into account',
    );
  }

  /**
   * Publier l'événement d'une issue que la machine vient d'annoncer (docs/adr/0010). Le runtime la remet
   * telle quelle, une fois sauvegardé l'état final qui l'a produite ; c'est ici qu'elle devient un événement
   * de l'application. Une panne de la publication remonte au runtime, qui la journalise : elle n'atteint
   * jamais la machine.
   */
  private publish(announcement: WorkflowAnnouncement<InvitationMachine>): Promise<void> {
    return this.deps.eventPublisher.publish(this.toEvent(announcement));
  }

  /**
   * L'événement d'une issue : son nom, et dans sa charge ce qu'il faut pour savoir de quelle demande il
   * parle sans rien connaître du workflow. La demande est la clé de l'instance ; la personne et l'objectif
   * sont dans le contexte de la machine, dont rien d'autre ne sort (ni l'adresse invitée, ni l'e-mail
   * rédigé). Un fait ajouté à la machine doit trouver ici son événement : sans lui, ce fichier ne compile
   * plus.
   */
  private toEvent({ key, fact, snapshot }: WorkflowAnnouncement<InvitationMachine>): InvitationOutcomeEvent {
    const id = this.deps.newEventId?.() ?? crypto.randomUUID();
    const request = {
      requestId: key,
      userId: snapshot.context.ownerId,
      objectiveId: snapshot.context.objectiveId,
    };

    switch (fact.type) {
      case 'invitation.succeeded':
        return {
          id,
          type: COLLABORATION_INVITATION_EVENTS.invitationSucceeded,
          payload: { ...request, invitationId: fact.invitationId },
        };
      case 'invitation.failed':
        return {
          id,
          type: COLLABORATION_INVITATION_EVENTS.invitationFailed,
          payload: { ...request, code: fact.code, step: fact.step, message: fact.message },
        };
    }
  }
}

import { Body, Controller, Delete, HttpCode, HttpStatus, Inject, Param, Patch, Post } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import type { AuthenticatedUserOutput } from '@org/auth';
import {
  AcceptInvitationUsecase,
  CancelInvitationUsecase,
  ChangeCollaboratorRightUsecase,
  DeclineInvitationUsecase,
  LeaveObjectiveUsecase,
  RemoveCollaboratorUsecase,
} from '@org/collaboration';
import { InviteCollaboratorWorkflow } from '@org/collaboration-invitation';
import { CurrentUser, Roles } from '../auth/auth.decorators';
import { openApiErrorSchema, openApiSchema } from '../http/openapi';
import { unwrap } from '../http/result';
import { objectiveIdParam } from '../objectives/objectives.schemas';
import type { ChangeCollaboratorRightBody, InviteCollaboratorBody } from './collaboration.schemas';
import {
  acceptedInvitationResponseSchema,
  changeCollaboratorRightSchema,
  collaboratorIdParam,
  collaboratorRightResponseSchema,
  invitationIdParam,
  invitationRequestResponseSchema,
  inviteCollaboratorSchema,
} from './collaboration.schemas';
import { TreeAccess } from '../tree-access/tree-access.decorators';

const invalidBody = { status: 400, description: 'VALIDATION_ERROR', schema: openApiErrorSchema() };
const ownerOnly = { status: 403, description: 'OWNER_ONLY', schema: openApiErrorSchema() };
const invitationNotFound = { status: 404, description: 'INVITATION_NOT_FOUND', schema: openApiErrorSchema() };
const collaboratorNotFound = {
  status: 404,
  description: 'COLLABORATOR_NOT_FOUND',
  schema: openApiErrorSchema(),
};

/**
 * Les gestes du propriétaire sur les invitations et les collaborateurs de son objectif principal, et
 * celui du collaborateur qui le quitte (docs/adr/0012-collaboration-sur-un-objectif.md).
 *
 * Les gestes du propriétaire exigent le propriétaire : un collaborateur y reçoit `403 OWNER_ONLY`.
 * Chaque geste filtre sur le propriétaire, et reçoit donc toujours l'id de la personne connectée :
 * pour une personne étrangère, l'objectif à partager, l'invitation ou le collaborateur sont
 * introuvables.
 *
 * Les gestes qui sont des cas d'usage rendent leur résultat : la personne étrangère y reçoit `404`.
 * Inviter est un workflow (`InviteCollaboratorWorkflow`) : la route le déclenche et répond `202` dès
 * que la demande est prise en compte, sans attendre la fin de l'invitation. Ce que le workflow en
 * décide (invitée, refusée, en panne), il le publie : ce n'est jamais la réponse de la route, pas même
 * pour la personne étrangère, dont la demande est refusée par le workflow.
 */
@ApiTags('collaboration')
@ApiBearerAuth()
@Controller({ path: 'objectives/:objectiveId', version: '2' })
export class ObjectiveCollaborationController {
  constructor(
    @Inject(InviteCollaboratorWorkflow) private readonly inviteCollaborator: InviteCollaboratorWorkflow,
    @Inject(CancelInvitationUsecase) private readonly cancelInvitation: CancelInvitationUsecase,
    @Inject(ChangeCollaboratorRightUsecase)
    private readonly changeCollaboratorRight: ChangeCollaboratorRightUsecase,
    @Inject(RemoveCollaboratorUsecase) private readonly removeCollaborator: RemoveCollaboratorUsecase,
    @Inject(LeaveObjectiveUsecase) private readonly leaveObjective: LeaveObjectiveUsecase,
  ) {}

  @Post('invitations')
  @HttpCode(HttpStatus.ACCEPTED)
  @Roles(['premium', 'admin'])
  @TreeAccess('owner', 'objectiveId')
  @ApiOperation({
    operationId: 'inviteCollaborator',
    summary:
      'Demander l’invitation d’une adresse e-mail à collaborer à son objectif principal, avec un droit',
    description:
      'Réservé aux rôles `premium` et `admin`. La demande est prise en compte (`202`), et l’invitation se ' +
      'déroule ensuite sans que la requête l’attende : la réponse ne dit pas si elle aboutit. Quand elle ' +
      'aboutit, elle apparaît parmi les invitations en attente de l’objectif (`getObjectiveParticipants`) ; ' +
      'sans compte à cette adresse, son titulaire reçoit un e-mail, sinon il la voit dans l’application. ' +
      'Un refus (objectif introuvable ou qui n’est pas principal, sa propre adresse, adresse déjà invitée ' +
      'ou déjà collaboratrice) ou une panne (l’e-mail qui ne part pas) n’est pas une réponse de cette ' +
      'route : le serveur l’annonce par un événement, qui porte `requestId`. Personne ne devient ' +
      'collaborateur avant d’avoir accepté.',
  })
  @ApiResponse({
    status: 202,
    description: 'La demande est prise en compte ; son issue sera annoncée par un événement',
    schema: openApiSchema(invitationRequestResponseSchema),
  })
  @ApiResponse(invalidBody)
  @ApiResponse({ status: 403, description: 'FORBIDDEN, OWNER_ONLY', schema: openApiErrorSchema() })
  async invite(
    @CurrentUser() user: AuthenticatedUserOutput,
    @Param('objectiveId', { schema: objectiveIdParam }) objectiveId: string,
    @Body({ schema: inviteCollaboratorSchema }) body: InviteCollaboratorBody,
  ) {
    return unwrap(
      await this.inviteCollaborator.invite({
        objectiveId,
        email: body.email,
        right: body.right,
        ownerId: user.id,
        invitedBy: { name: user.name, email: user.email },
      }),
    );
  }

  @Delete('invitations/:invitationId')
  @HttpCode(HttpStatus.NO_CONTENT)
  @TreeAccess('owner', 'objectiveId')
  @ApiOperation({
    operationId: 'cancelInvitation',
    summary: "Annuler une invitation à laquelle l'invité n'a pas encore répondu",
  })
  @ApiResponse({ status: 204, description: 'Invitation annulée' })
  @ApiResponse(ownerOnly)
  @ApiResponse(invitationNotFound)
  async cancel(
    @CurrentUser() user: AuthenticatedUserOutput,
    @Param('objectiveId', { schema: objectiveIdParam }) objectiveId: string,
    @Param('invitationId', { schema: invitationIdParam }) invitationId: string,
  ): Promise<void> {
    unwrap(await this.cancelInvitation.execute({ objectiveId, invitationId, ownerId: user.id }));
  }

  @Patch('collaborators/:collaboratorId/change-right')
  @TreeAccess('owner', 'objectiveId')
  @ApiOperation({
    operationId: 'changeCollaboratorRight',
    summary: "Passer un collaborateur de la lecture à l'écriture, ou l'inverse",
    description:
      '`collaboratorId` est l’id de la personne. Le changement compte dès sa requête suivante ; ' +
      'redonner le même droit réussit.',
  })
  @ApiResponse({ status: 200, schema: openApiSchema(collaboratorRightResponseSchema) })
  @ApiResponse(invalidBody)
  @ApiResponse(ownerOnly)
  @ApiResponse(collaboratorNotFound)
  async changeRight(
    @CurrentUser() user: AuthenticatedUserOutput,
    @Param('objectiveId', { schema: objectiveIdParam }) objectiveId: string,
    @Param('collaboratorId', { schema: collaboratorIdParam }) collaboratorId: string,
    @Body({ schema: changeCollaboratorRightSchema }) body: ChangeCollaboratorRightBody,
  ) {
    return unwrap(
      await this.changeCollaboratorRight.execute({
        objectiveId,
        collaboratorId,
        right: body.right,
        ownerId: user.id,
      }),
    );
  }

  @Delete('collaborators/:collaboratorId')
  @HttpCode(HttpStatus.NO_CONTENT)
  @TreeAccess('owner', 'objectiveId')
  @ApiOperation({
    operationId: 'removeCollaborator',
    summary: "Retirer un collaborateur, qui ne voit plus l'objectif",
    description: 'Ce qu’il a ajouté ou changé reste dans l’arbre, qui est tout entier au propriétaire.',
  })
  @ApiResponse({ status: 204, description: 'Collaborateur retiré' })
  @ApiResponse(ownerOnly)
  @ApiResponse(collaboratorNotFound)
  async remove(
    @CurrentUser() user: AuthenticatedUserOutput,
    @Param('objectiveId', { schema: objectiveIdParam }) objectiveId: string,
    @Param('collaboratorId', { schema: collaboratorIdParam }) collaboratorId: string,
  ): Promise<void> {
    unwrap(await this.removeCollaborator.execute({ objectiveId, collaboratorId, ownerId: user.id }));
  }

  /** Le geste du collaborateur lui-même : il ne vise que sa propre collaboration. */
  @Post('leave')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({
    operationId: 'leaveObjective',
    summary: 'Quitter un objectif partagé',
    description:
      'Le collaborateur lui-même, quel que soit son droit. Il n’emporte rien de ce qu’il a ajouté. ' +
      'Qui n’y collabore pas n’a rien à quitter, le propriétaire compris : `COLLABORATOR_NOT_FOUND`.',
  })
  @ApiResponse({ status: 204, description: 'Objectif quitté' })
  @ApiResponse(collaboratorNotFound)
  async leave(
    @CurrentUser() user: AuthenticatedUserOutput,
    @Param('objectiveId', { schema: objectiveIdParam }) objectiveId: string,
  ): Promise<void> {
    unwrap(await this.leaveObjective.execute({ objectiveId, collaboratorId: user.id }));
  }
}

/**
 * Les gestes de l'invité : répondre à une invitation faite à l'adresse de son compte, celle de la
 * personne connectée, jamais lue dans la requête. Toute autre invitation lui est introuvable.
 */
@ApiTags('collaboration')
@ApiBearerAuth()
@Controller({ path: 'invitations', version: '2' })
export class InvitationsController {
  constructor(
    @Inject(AcceptInvitationUsecase) private readonly acceptInvitation: AcceptInvitationUsecase,
    @Inject(DeclineInvitationUsecase) private readonly declineInvitation: DeclineInvitationUsecase,
  ) {}

  @Post(':invitationId/accept')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    operationId: 'acceptInvitation',
    summary: "Accepter une invitation : devenir collaborateur de l'objectif, avec le droit proposé",
  })
  @ApiResponse({ status: 200, schema: openApiSchema(acceptedInvitationResponseSchema) })
  @ApiResponse(invitationNotFound)
  async accept(
    @CurrentUser() user: AuthenticatedUserOutput,
    @Param('invitationId', { schema: invitationIdParam }) invitationId: string,
  ) {
    return unwrap(
      await this.acceptInvitation.execute({ invitationId, inviteeId: user.id, inviteeEmail: user.email }),
    );
  }

  @Post(':invitationId/decline')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({ operationId: 'declineInvitation', summary: 'Refuser une invitation, qui disparaît' })
  @ApiResponse({ status: 204, description: 'Invitation refusée' })
  @ApiResponse(invitationNotFound)
  async decline(
    @CurrentUser() user: AuthenticatedUserOutput,
    @Param('invitationId', { schema: invitationIdParam }) invitationId: string,
  ): Promise<void> {
    unwrap(
      await this.declineInvitation.execute({ invitationId, inviteeId: user.id, inviteeEmail: user.email }),
    );
  }
}

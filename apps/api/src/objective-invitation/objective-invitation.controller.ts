import { Body, Controller, Delete, HttpCode, HttpStatus, Inject, Param, Post } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import type { AuthenticatedUserOutput } from '@org/auth';
import { ObjectiveInvitationWorkflow } from '@org/objective-invitation';
import { CurrentUser, Roles } from '../auth/auth.decorators';
import { RequiresAccess } from '../authorization/authorization.guard';
import { openApiErrorSchema, openApiSchema } from '../http/openapi';
import { unwrap } from '../http/result';
import { idSchema } from '../http/schemas';
import type { InviteToObjectiveBody } from './objective-invitation.schemas';
import { invitationRequestResponseSchema, inviteToObjectiveSchema } from './objective-invitation.schemas';

@ApiTags('objectives')
@ApiBearerAuth()
@Controller({ path: 'objectives/:objectiveId/invitations', version: '2' })
export class ObjectiveInvitationController {
  constructor(@Inject(ObjectiveInvitationWorkflow) private readonly workflow: ObjectiveInvitationWorkflow) {}

  /**
   * Prendre la demande, sans en attendre l'issue : une adresse déjà invitée ou la sienne ne se voient pas
   * dans la réponse, mais dans l'événement `objective-invitation.failed`.
   */
  @Post()
  @Roles(['premium', 'admin'])
  @RequiresAccess({ resource: 'objective', relation: 'can_invite', idParam: 'objectiveId' })
  @HttpCode(HttpStatus.ACCEPTED)
  @ApiOperation({
    operationId: 'inviteToObjective',
    summary: 'Inviter le titulaire d’une adresse e-mail sur un objectif, en lecture ou en écriture',
    description: 'La demande est prise ; son issue est annoncée ensuite par un événement du serveur.',
  })
  @ApiResponse({ status: 202, schema: openApiSchema(invitationRequestResponseSchema) })
  @ApiResponse({ status: 400, description: 'VALIDATION_ERROR', schema: openApiErrorSchema() })
  @ApiResponse({ status: 403, description: 'FORBIDDEN', schema: openApiErrorSchema() })
  @ApiResponse({ status: 404, description: 'OBJECTIVE_NOT_FOUND', schema: openApiErrorSchema() })
  async invite(
    @CurrentUser() user: AuthenticatedUserOutput,
    @Param('objectiveId', { schema: idSchema }) objectiveId: string,
    @Body({ schema: inviteToObjectiveSchema }) body: InviteToObjectiveBody,
  ) {
    return unwrap(
      await this.workflow.invite({
        userId: user.id,
        objectiveId,
        recipient: body.email,
        right: body.right,
      }),
    );
  }

  /**
   * Prendre la demande, sans en attendre l'issue. Pas de `@Roles` : qui n'est plus premium annule encore ce qu'il
   * a proposé. La garde ne regarde que l'objectif ; que l'invitation porte sur lui, le workflow le vérifie.
   */
  @Delete(':invitationId')
  @RequiresAccess({ resource: 'objective', relation: 'can_invite', idParam: 'objectiveId' })
  @HttpCode(HttpStatus.ACCEPTED)
  @ApiOperation({
    operationId: 'cancelInvitation',
    summary: 'Annuler une invitation en attente sur un objectif, qui disparaît',
    description: 'La demande est prise ; son issue est annoncée ensuite par un événement du serveur.',
  })
  @ApiResponse({ status: 202, schema: openApiSchema(invitationRequestResponseSchema) })
  @ApiResponse({ status: 400, description: 'VALIDATION_ERROR', schema: openApiErrorSchema() })
  @ApiResponse({ status: 404, description: 'OBJECTIVE_NOT_FOUND', schema: openApiErrorSchema() })
  async cancel(
    @CurrentUser() user: AuthenticatedUserOutput,
    @Param('objectiveId', { schema: idSchema }) objectiveId: string,
    @Param('invitationId', { schema: idSchema }) invitationId: string,
  ) {
    return unwrap(await this.workflow.cancel({ userId: user.id, objectiveId, invitationId }));
  }
}

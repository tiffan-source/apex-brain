import { Body, Controller, HttpCode, HttpStatus, Inject, Param, Post } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import type { AuthenticatedUserOutput } from '@org/auth';
import { InviteToObjectiveWorkflow } from '@org/objective-invitation';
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
  constructor(@Inject(InviteToObjectiveWorkflow) private readonly workflow: InviteToObjectiveWorkflow) {}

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
    summary: 'Inviter le titulaire d’une adresse e-mail sur un objectif, en lecture',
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
      await this.workflow.request({
        userId: user.id,
        inviter: user.email,
        objectiveId,
        recipient: body.email,
        right: body.right,
      }),
    );
  }
}

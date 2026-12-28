import { Controller, HttpCode, HttpStatus, Inject, Param, Post } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import type { AuthenticatedUserOutput } from '@org/auth';
import { ObjectiveInvitationWorkflow } from '@org/objective-invitation';
import { CurrentUser } from '../auth/auth.decorators';
import { openApiErrorSchema, openApiSchema } from '../http/openapi';
import { unwrap } from '../http/result';
import { idSchema } from '../http/schemas';
import { invitationRequestResponseSchema } from './objective-invitation.schemas';

/**
 * Les gestes de l'invité. Il n'a encore aucun droit sur l'objectif : la route ne le nomme pas.
 *
 * Pas de `@RequiresAccess` : OpenFGA ne connaît pas les invitations, et c'est le workflow qui vérifie que
 * celle-ci est adressée à la personne. Ni de `@Roles` : tout compte peut répondre.
 */
@ApiTags('invitations')
@ApiBearerAuth()
@Controller({ path: 'invitations', version: '2' })
export class InvitationController {
  constructor(@Inject(ObjectiveInvitationWorkflow) private readonly workflow: ObjectiveInvitationWorkflow) {}

  /** Prendre la demande, sans en attendre l'issue. */
  @Post(':invitationId/accept')
  @HttpCode(HttpStatus.ACCEPTED)
  @ApiOperation({
    operationId: 'acceptInvitation',
    summary: 'Accepter une invitation, et devenir collaborateur de l’objectif',
    description: 'La demande est prise ; son issue est annoncée ensuite par un événement du serveur.',
  })
  @ApiResponse({ status: 202, schema: openApiSchema(invitationRequestResponseSchema) })
  @ApiResponse({ status: 400, description: 'VALIDATION_ERROR', schema: openApiErrorSchema() })
  async accept(
    @CurrentUser() user: AuthenticatedUserOutput,
    @Param('invitationId', { schema: idSchema }) invitationId: string,
  ) {
    return unwrap(await this.workflow.accept({ userId: user.id, invitationId }));
  }

  /** Prendre la demande, sans en attendre l'issue. */
  @Post(':invitationId/decline')
  @HttpCode(HttpStatus.ACCEPTED)
  @ApiOperation({
    operationId: 'declineInvitation',
    summary: 'Refuser une invitation, qui disparaît',
    description: 'La demande est prise ; son issue est annoncée ensuite par un événement du serveur.',
  })
  @ApiResponse({ status: 202, schema: openApiSchema(invitationRequestResponseSchema) })
  @ApiResponse({ status: 400, description: 'VALIDATION_ERROR', schema: openApiErrorSchema() })
  async decline(
    @CurrentUser() user: AuthenticatedUserOutput,
    @Param('invitationId', { schema: idSchema }) invitationId: string,
  ) {
    return unwrap(await this.workflow.decline({ userId: user.id, invitationId }));
  }
}

import { Controller, Delete, HttpCode, HttpStatus, Inject, Param, Post } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import type { AuthenticatedUserOutput } from '@org/auth';
import { ObjectiveCollaborationWorkflow } from '@org/objective-collaboration';
import { CurrentUser } from '../auth/auth.decorators';
import { RequiresAccess } from '../authorization/authorization.guard';
import { openApiErrorSchema, openApiSchema } from '../http/openapi';
import { unwrap } from '../http/result';
import { idSchema } from '../http/schemas';
import { collaborationRequestResponseSchema } from './objective-collaboration.schemas';

@ApiTags('objectives')
@ApiBearerAuth()
@Controller({ path: 'objectives/:objectiveId', version: '2' })
export class ObjectiveCollaborationController {
  constructor(
    @Inject(ObjectiveCollaborationWorkflow) private readonly workflow: ObjectiveCollaborationWorkflow,
  ) {}

  /**
   * Prendre la demande, sans en attendre l'issue : une personne qui ne collabore pas ne se voit pas dans la réponse,
   * mais dans l'événement `objective-collaboration.remove.failed`. Pas de `@Roles` : qui n'est plus premium peut
   * toujours réduire un accès (docs/adr/0012).
   */
  @Delete('collaborators/:collaboratorId')
  @RequiresAccess({ resource: 'objective', relation: 'can_remove_collaborator', idParam: 'objectiveId' })
  @HttpCode(HttpStatus.ACCEPTED)
  @ApiOperation({
    operationId: 'removeCollaborator',
    summary: 'Retirer un collaborateur d’un objectif, qui perd tout accès à celui-ci',
    description: 'La demande est prise ; son issue est annoncée ensuite par un événement du serveur.',
  })
  @ApiResponse({ status: 202, schema: openApiSchema(collaborationRequestResponseSchema) })
  @ApiResponse({ status: 400, description: 'VALIDATION_ERROR', schema: openApiErrorSchema() })
  @ApiResponse({ status: 404, description: 'OBJECTIVE_NOT_FOUND', schema: openApiErrorSchema() })
  async remove(
    @CurrentUser() user: AuthenticatedUserOutput,
    @Param('objectiveId', { schema: idSchema }) objectiveId: string,
    @Param('collaboratorId', { schema: idSchema }) collaboratorId: string,
  ) {
    return unwrap(await this.workflow.remove({ userId: user.id, objectiveId, collaboratorId }));
  }

  /**
   * Prendre la demande de la personne connectée, pour elle seule. Le propriétaire peut la faire, et apprend par
   * l'événement `objective-collaboration.leave.failed` pourquoi il ne part pas : un `404` lui ferait croire que son
   * objectif a disparu.
   */
  @Post('leave')
  @RequiresAccess({ resource: 'objective', relation: 'can_request_leave', idParam: 'objectiveId' })
  @HttpCode(HttpStatus.ACCEPTED)
  @ApiOperation({
    operationId: 'leaveObjective',
    summary: 'Quitter un objectif partagé, et perdre tout accès à celui-ci',
    description: 'La demande est prise ; son issue est annoncée ensuite par un événement du serveur.',
  })
  @ApiResponse({ status: 202, schema: openApiSchema(collaborationRequestResponseSchema) })
  @ApiResponse({ status: 400, description: 'VALIDATION_ERROR', schema: openApiErrorSchema() })
  @ApiResponse({ status: 404, description: 'OBJECTIVE_NOT_FOUND', schema: openApiErrorSchema() })
  async leave(
    @CurrentUser() user: AuthenticatedUserOutput,
    @Param('objectiveId', { schema: idSchema }) objectiveId: string,
  ) {
    return unwrap(await this.workflow.leave({ userId: user.id, objectiveId }));
  }
}

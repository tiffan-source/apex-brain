import { Controller, Delete, HttpCode, HttpStatus, Inject, Param } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import { CollaborationService } from '@org/objective-invitation';
import { RequiresAccess } from '../authorization/authorization.guard';
import { resourceNotFound } from '../http/api-error';
import { openApiErrorSchema } from '../http/openapi';
import { idSchema } from '../http/schemas';

/** Les collaborateurs d'un objectif. Ils ne vivent que dans OpenFGA : aucun workflow, la réponse donne l'issue. */
@ApiTags('objectives')
@ApiBearerAuth()
@Controller({ path: 'objectives/:objectiveId/collaborators', version: '2' })
export class ObjectiveCollaboratorController {
  constructor(@Inject(CollaborationService) private readonly collaborations: CollaborationService) {}

  /** Pas de `@Roles` : qui n'est plus premium retire encore l'accès qu'il a donné. */
  @Delete(':collaboratorId')
  @RequiresAccess({ resource: 'objective', relation: 'can_invite', idParam: 'objectiveId' })
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({
    operationId: 'removeCollaborator',
    summary: 'Retirer un collaborateur d’un objectif, auquel il n’a plus accès',
  })
  @ApiResponse({ status: 204 })
  @ApiResponse({ status: 400, description: 'VALIDATION_ERROR', schema: openApiErrorSchema() })
  @ApiResponse({
    status: 404,
    description: 'OBJECTIVE_NOT_FOUND, COLLABORATOR_NOT_FOUND',
    schema: openApiErrorSchema(),
  })
  async remove(
    @Param('objectiveId', { schema: idSchema }) objectiveId: string,
    @Param('collaboratorId', { schema: idSchema }) collaboratorId: string,
  ): Promise<void> {
    if (!(await this.collaborations.removeCollaborator(collaboratorId, objectiveId))) {
      throw resourceNotFound({ type: 'collaborator', id: collaboratorId });
    }
  }
}

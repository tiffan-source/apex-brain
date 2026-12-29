import { Controller, HttpCode, HttpStatus, Inject, Param, Post } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import type { AuthenticatedUserOutput } from '@org/auth';
import { CollaborationService, ObjectiveService } from '@org/objective-invitation';
import { CurrentUser } from '../auth/auth.decorators';
import { RequiresAccess } from '../authorization/authorization.guard';
import { DomainFailureException, resourceNotFound } from '../http/api-error';
import { openApiErrorSchema } from '../http/openapi';
import { idSchema } from '../http/schemas';

@ApiTags('objectives')
@ApiBearerAuth()
@Controller({ path: 'objectives/:objectiveId', version: '2' })
export class ObjectiveCollaboratorController {
  constructor(
    @Inject(ObjectiveService) private readonly objectives: ObjectiveService,
    @Inject(CollaborationService) private readonly collaborations: CollaborationService,
  ) {}

  @Post('leave')
  @RequiresAccess({ resource: 'objective', relation: 'can_request_leave', idParam: 'objectiveId' })
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({ operationId: 'leaveObjective', summary: 'Quitter un objectif partagé' })
  @ApiResponse({ status: 204, description: 'Le compte connecté a perdu son accès à cet objectif.' })
  @ApiResponse({ status: 400, description: 'VALIDATION_ERROR', schema: openApiErrorSchema() })
  @ApiResponse({ status: 401, description: 'UNAUTHENTICATED', schema: openApiErrorSchema() })
  @ApiResponse({ status: 404, description: 'OBJECTIVE_NOT_FOUND', schema: openApiErrorSchema() })
  @ApiResponse({ status: 409, description: 'OWNER_CANNOT_LEAVE', schema: openApiErrorSchema() })
  @ApiResponse({ status: 500, description: 'UNKNOWN_ERROR', schema: openApiErrorSchema() })
  async leave(
    @CurrentUser() user: AuthenticatedUserOutput,
    @Param('objectiveId', { schema: idSchema }) objectiveId: string,
  ): Promise<void> {
    // Les relations peuvent encore subsister après la suppression de l'objectif.
    if (!(await this.objectives.isMainObjective(objectiveId))) {
      throw resourceNotFound({ type: 'objective', id: objectiveId });
    }

    const result = await this.collaborations.leaveObjective(user.id, objectiveId);
    if (result === 'owner') {
      throw new DomainFailureException({
        code: 'OWNER_CANNOT_LEAVE',
        message: 'The owner cannot leave their objective',
      });
    }
    if (result === 'absent') throw resourceNotFound({ type: 'objective', id: objectiveId });
  }
}

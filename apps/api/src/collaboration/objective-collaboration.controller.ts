import { Controller, HttpCode, HttpStatus, Inject, Param, Post } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import type { AuthenticatedUserOutput } from '@org/auth';
import { LeaveSharedResourceUsecase } from '@org/collaboration';
import { CurrentUser } from '../auth/auth.decorators';
import { RequiresAccess } from '../authorization/authorization.guard';
import { openApiErrorSchema } from '../http/openapi';
import { unwrap } from '../http/result';
import { idSchema } from '../http/schemas';

/** Les gestes d'un collaborateur sur sa collaboration : ceux du domaine collaboration, pour un objectif. */
@ApiTags('objectives')
@ApiBearerAuth()
@Controller({ path: 'objectives/:objectiveId', version: '2' })
export class ObjectiveCollaborationController {
  constructor(
    @Inject(LeaveSharedResourceUsecase) private readonly leaveSharedResource: LeaveSharedResourceUsecase,
  ) {}

  /**
   * La garde laisse passer tout participant, le propriétaire compris : c'est le cas d'usage qui lui refuse de
   * partir, pour qu'il apprenne pourquoi (`409`) au lieu de ne plus trouver son objectif. Pas de `@Roles` : tout
   * compte peut quitter.
   */
  @Post('leave')
  @RequiresAccess({ resource: 'objective', relation: 'can_leave', idParam: 'objectiveId' })
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({
    operationId: 'leaveObjective',
    summary: 'Quitter un objectif partagé : mettre fin soi-même à sa collaboration',
  })
  @ApiResponse({ status: 204, description: 'La collaboration a pris fin' })
  @ApiResponse({ status: 400, description: 'VALIDATION_ERROR', schema: openApiErrorSchema() })
  @ApiResponse({
    status: 404,
    description: 'OBJECTIVE_NOT_FOUND, COLLABORATION_NOT_FOUND',
    schema: openApiErrorSchema(),
  })
  @ApiResponse({ status: 409, description: 'OWNER_CANNOT_LEAVE', schema: openApiErrorSchema() })
  async leave(
    @CurrentUser() user: AuthenticatedUserOutput,
    @Param('objectiveId', { schema: idSchema }) objectiveId: string,
  ): Promise<void> {
    unwrap(
      await this.leaveSharedResource.execute({
        userId: user.id,
        resource: { type: 'objective', id: objectiveId },
      }),
    );
  }
}

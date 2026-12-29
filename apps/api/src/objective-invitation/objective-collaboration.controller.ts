import { Controller, HttpCode, HttpStatus, Inject, Param, Post } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import type { AuthenticatedUserOutput } from '@org/auth';
import { CollaborationService } from '@org/objective-invitation';
import { CurrentUser } from '../auth/auth.decorators';
import { openApiErrorSchema } from '../http/openapi';
import { unwrap } from '../http/result';
import { idSchema } from '../http/schemas';

/**
 * Ce qu'un collaborateur fait de sa collaboration, une fois l'invitation acceptée (docs/adr/0016). Sans workflow :
 * le geste ne touche que le système d'autorisation, et la réponse en donne l'issue.
 */
@ApiTags('objectives')
@ApiBearerAuth()
@Controller({ path: 'objectives/:objectiveId', version: '2' })
export class ObjectiveCollaborationController {
  constructor(@Inject(CollaborationService) private readonly collaboration: CollaborationService) {}

  /**
   * Pas de `@RequiresAccess` : la garde ne sait répondre que `404`, or la propriétaire doit apprendre pourquoi elle
   * ne part pas (`409`). Le geste lit donc lui-même ce que la personne est pour l'objectif, et n'efface que sa
   * propre relation. Pas de `@Roles` non plus : tout compte peut quitter.
   */
  @Post('leave')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({
    operationId: 'leaveObjective',
    summary: 'Quitter un objectif partagé : mettre fin soi-même à sa collaboration',
  })
  @ApiResponse({ status: 204, description: 'La collaboration a pris fin' })
  @ApiResponse({ status: 400, description: 'VALIDATION_ERROR', schema: openApiErrorSchema() })
  @ApiResponse({ status: 404, description: 'OBJECTIVE_NOT_FOUND', schema: openApiErrorSchema() })
  @ApiResponse({ status: 409, description: 'OWNER_CANNOT_LEAVE', schema: openApiErrorSchema() })
  async leave(
    @CurrentUser() user: AuthenticatedUserOutput,
    @Param('objectiveId', { schema: idSchema }) objectiveId: string,
  ): Promise<void> {
    unwrap(await this.collaboration.leave({ userId: user.id, objectiveId }));
  }
}

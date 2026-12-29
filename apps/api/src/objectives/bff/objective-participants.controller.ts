import { Controller, Get, Inject, Param } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import { Authorization } from '@org/authorization';
import { RequiresAccess } from '../../authorization/authorization.guard';
import { openApiErrorSchema, openApiSchema } from '../../http/openapi';
import { objectiveIdParam } from '../objectives.schemas';
import { objectiveParticipantsResponseSchema } from './objective-participants.schemas';

/** BFF : qui participe à un objectif, lu directement dans le système d'autorisation. */
@ApiTags('bff')
@ApiBearerAuth()
@Controller({ path: 'bff', version: '2' })
export class ObjectiveParticipantsController {
  constructor(@Inject(Authorization) private readonly authorization: Authorization) {}

  @Get('objectives/:objectiveId/participants')
  @RequiresAccess({ resource: 'objective', relation: 'can_view_participants', idParam: 'objectiveId' })
  @ApiOperation({
    operationId: 'getObjectiveParticipants',
    summary: 'Qui participe à un objectif : son propriétaire et ses collaborateurs',
  })
  @ApiResponse({ status: 200, schema: openApiSchema(objectiveParticipantsResponseSchema) })
  @ApiResponse({ status: 404, description: 'OBJECTIVE_NOT_FOUND', schema: openApiErrorSchema() })
  async participants(@Param('objectiveId', { schema: objectiveIdParam }) objectiveId: string) {
    const resource = { type: 'objective', id: objectiveId };
    const [participants, owners] = await Promise.all([
      this.authorization.listUsers({ relation: 'participant', resource }),
      this.authorization.listUsers({ relation: 'owner', resource }),
    ]);

    return { participants: participants.map((id) => ({ id, isOwner: owners.includes(id) })) };
  }
}

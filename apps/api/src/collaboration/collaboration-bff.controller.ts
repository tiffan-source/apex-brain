import { Controller, Get, Inject, Param } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import type { AuthenticatedUserOutput } from '@org/auth';
import {
  GetInvitationsQuery,
  GetParticipantsQuery,
  GetSharedObjectiveTreeQuery,
} from '@org/collaboration/bff';
import { CurrentUser } from '../auth/auth.decorators';
import { DomainFailureException } from '../http/api-error';
import { openApiErrorSchema, openApiSchema } from '../http/openapi';
import { objectiveIdParam } from '../objectives/objectives.schemas';
import {
  invitationsResponseSchema,
  participantsResponseSchema,
  sharedObjectiveTreeResponseSchema,
} from './collaboration.schemas';
import { OwnerId, TreeAccess } from '../tree-access/tree-access.decorators';

/**
 * BFF : les lectures de la collaboration, taillées pour les clients d'Apex (web et mobile). Elles
 * passent directement par leur port, implémenté par l'infrastructure, sans cas d'usage
 * (docs/adr/0006-commandes-et-bff.md).
 */
@ApiTags('bff')
@ApiBearerAuth()
@Controller({ path: 'bff', version: '2' })
export class CollaborationBffController {
  constructor(
    @Inject(GetSharedObjectiveTreeQuery) private readonly getSharedObjectiveTree: GetSharedObjectiveTreeQuery,
    @Inject(GetParticipantsQuery) private readonly getParticipants: GetParticipantsQuery,
    @Inject(GetInvitationsQuery) private readonly getInvitations: GetInvitationsQuery,
  ) {}

  @Get('shared-objective-tree')
  @ApiOperation({
    operationId: 'getSharedObjectiveTree',
    summary: 'Les objectifs partagés avec la personne, chacun avec tout son arbre',
    description:
      'Les objectifs principaux où la personne est collaboratrice, à part des siens (`objective-tree`). ' +
      'Chacun a les mêmes nœuds que dans `objective-tree`, plus `right` (son droit) et `owner` (à qui il est).',
  })
  @ApiResponse({ status: 200, schema: openApiSchema(sharedObjectiveTreeResponseSchema) })
  sharedTree(@CurrentUser() user: AuthenticatedUserOutput) {
    return this.getSharedObjectiveTree.execute({ collaboratorId: user.id });
  }

  @Get('objectives/:objectiveId/participants')
  @TreeAccess('read', 'objectiveId')
  @ApiOperation({
    operationId: 'getObjectiveParticipants',
    summary: "Les participants d'un objectif principal : son propriétaire et ses collaborateurs",
    description:
      'Tout participant la lit. `pendingInvitations` n’est rempli que pour le propriétaire : les ' +
      'invitations en attente ne regardent que lui.',
  })
  @ApiResponse({ status: 200, schema: openApiSchema(participantsResponseSchema) })
  @ApiResponse({ status: 404, description: 'OBJECTIVE_NOT_FOUND', schema: openApiErrorSchema() })
  async participants(
    @CurrentUser() user: AuthenticatedUserOutput,
    @OwnerId() ownerId: string,
    @Param('objectiveId', { schema: objectiveIdParam }) objectiveId: string,
  ) {
    const participants = await this.getParticipants.execute({ objectiveId, ownerId, readerId: user.id });

    if (!participants) {
      throw new DomainFailureException({
        code: 'OBJECTIVE_NOT_FOUND',
        message: `Objective with ID ${objectiveId} not found`,
      });
    }

    return participants;
  }

  @Get('invitations')
  @ApiOperation({
    operationId: 'getInvitations',
    summary: "Les invitations faites à l'adresse du compte de la personne",
    description:
      'Qui invite, le titre de l’objectif et le droit proposé : rien de l’arbre avant d’avoir accepté.',
  })
  @ApiResponse({ status: 200, schema: openApiSchema(invitationsResponseSchema) })
  invitations(@CurrentUser() user: AuthenticatedUserOutput) {
    return this.getInvitations.execute({ inviteeEmail: user.email });
  }
}

import { Body, Controller, Delete, Get, HttpCode, HttpStatus, Inject, Param, Patch } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import type { AuthenticatedUserOutput } from '@org/auth';
import {
  CompleteTaskUsecase,
  DeleteTaskUsecase,
  MoveTaskUsecase,
  RenameTaskUsecase,
  ReopenTaskUsecase,
  ReprioritizeTaskUsecase,
  WhatIsTodayFocusUsecase,
} from '@org/objective';
import { CurrentUser } from '../../auth/auth.decorators';
import { OwnerId, TreeAccess } from '../../collaboration/tree-access.decorators';
import { openApiErrorSchema, openApiSchema } from '../../http/openapi';
import { unwrap } from '../../http/result';
import { taskIdParam, todayFocusResponseSchema } from '../objectives.schemas';
import type { MoveTaskBody, RenameBody, ReprioritizeTaskBody } from './objectives.v2.schemas';
import {
  moveTaskSchema,
  renameSchema,
  reprioritizeTaskSchema,
  taskCommandResponseSchema,
} from './objectives.v2.schemas';

const taskNotFound = { status: 404, description: 'TASK_NOT_FOUND', schema: openApiErrorSchema() };
const invalidBody = { status: 400, description: 'VALIDATION_ERROR', schema: openApiErrorSchema() };
const writeRightRequired = { status: 403, description: 'WRITE_RIGHT_REQUIRED', schema: openApiErrorSchema() };
const ownerOnly = { status: 403, description: 'OWNER_ONLY', schema: openApiErrorSchema() };
const taskResponse = { status: 200, schema: openApiSchema(taskCommandResponseSchema) };

/**
 * Les commandes sur un pas (un geste nommé chacune, le pas modifié en retour) et le focus du jour.
 *
 * Chaque route qui vise un pas déclare ce qu'elle exige sur son arbre (`@TreeAccess`) : le changer
 * demande l'écriture, et la commande reçoit `@OwnerId()`, le propriétaire de l'arbre quand c'est un
 * collaborateur qui agit ; l'effacer reste au propriétaire. Le focus du jour ne vise l'arbre de
 * personne d'autre : il reste calculé sur les objectifs dont on est propriétaire.
 */
@ApiTags('tasks')
@ApiBearerAuth()
@Controller({ path: 'tasks', version: '2' })
export class TasksV2Controller {
  constructor(
    @Inject(RenameTaskUsecase) private readonly renameTask: RenameTaskUsecase,
    @Inject(ReprioritizeTaskUsecase) private readonly reprioritizeTask: ReprioritizeTaskUsecase,
    @Inject(MoveTaskUsecase) private readonly moveTask: MoveTaskUsecase,
    @Inject(CompleteTaskUsecase) private readonly completeTask: CompleteTaskUsecase,
    @Inject(ReopenTaskUsecase) private readonly reopenTask: ReopenTaskUsecase,
    @Inject(DeleteTaskUsecase) private readonly deleteTask: DeleteTaskUsecase,
    @Inject(WhatIsTodayFocusUsecase) private readonly whatIsTodayFocus: WhatIsTodayFocusUsecase,
  ) {}

  @Get('today-focus')
  @ApiOperation({
    operationId: 'whatIsTodayFocus',
    summary: 'Les cinq pas sur lesquels se concentrer aujourd’hui',
  })
  @ApiResponse({ status: 200, schema: openApiSchema(todayFocusResponseSchema) })
  async todayFocus(@CurrentUser() user: AuthenticatedUserOutput) {
    return unwrap(await this.whatIsTodayFocus.execute(user.id));
  }

  @Patch(':taskId/rename')
  @TreeAccess('write', 'taskId')
  @ApiOperation({ operationId: 'renameTask', summary: 'Donner un nouveau titre à un pas' })
  @ApiResponse(taskResponse)
  @ApiResponse(invalidBody)
  @ApiResponse(writeRightRequired)
  @ApiResponse(taskNotFound)
  async rename(
    @OwnerId() ownerId: string,
    @Param('taskId', { schema: taskIdParam }) taskId: string,
    @Body({ schema: renameSchema }) body: RenameBody,
  ) {
    return unwrap(await this.renameTask.execute({ taskId, title: body.title, ownerId }));
  }

  @Patch(':taskId/reprioritize')
  @TreeAccess('write', 'taskId')
  @ApiOperation({ operationId: 'reprioritizeTask', summary: "Revoir l'importance et l'urgence d'un pas" })
  @ApiResponse(taskResponse)
  @ApiResponse(invalidBody)
  @ApiResponse(writeRightRequired)
  @ApiResponse(taskNotFound)
  async reprioritize(
    @OwnerId() ownerId: string,
    @Param('taskId', { schema: taskIdParam }) taskId: string,
    @Body({ schema: reprioritizeTaskSchema }) body: ReprioritizeTaskBody,
  ) {
    return unwrap(await this.reprioritizeTask.execute({ taskId, ...body, ownerId }));
  }

  /**
   * L'entrée vérifie le droit sur l'arbre du pas ; c'est le domaine qui refuse une destination hors
   * de cet arbre (ADR 0011) : un collaborateur ne déplace rien vers un autre objectif du propriétaire.
   */
  @Patch(':taskId/move')
  @TreeAccess('write', 'taskId')
  @ApiOperation({
    operationId: 'moveTask',
    summary: 'Déplacer un pas vers un autre objectif ou une autre étape',
  })
  @ApiResponse(taskResponse)
  @ApiResponse(invalidBody)
  @ApiResponse(writeRightRequired)
  @ApiResponse({
    status: 404,
    description: 'TASK_NOT_FOUND, OBJECTIVE_NOT_FOUND',
    schema: openApiErrorSchema(),
  })
  async move(
    @OwnerId() ownerId: string,
    @Param('taskId', { schema: taskIdParam }) taskId: string,
    @Body({ schema: moveTaskSchema }) body: MoveTaskBody,
  ) {
    return unwrap(await this.moveTask.execute({ taskId, objectiveId: body.objectiveId, ownerId }));
  }

  @Patch(':taskId/complete')
  @TreeAccess('write', 'taskId')
  @ApiOperation({ operationId: 'completeTask', summary: 'Marquer un pas comme fait' })
  @ApiResponse(taskResponse)
  @ApiResponse(writeRightRequired)
  @ApiResponse(taskNotFound)
  async complete(@OwnerId() ownerId: string, @Param('taskId', { schema: taskIdParam }) taskId: string) {
    return unwrap(await this.completeTask.execute({ taskId, ownerId }));
  }

  @Patch(':taskId/reopen')
  @TreeAccess('write', 'taskId')
  @ApiOperation({ operationId: 'reopenTask', summary: 'Remettre un pas à faire' })
  @ApiResponse(taskResponse)
  @ApiResponse(writeRightRequired)
  @ApiResponse(taskNotFound)
  async reopen(@OwnerId() ownerId: string, @Param('taskId', { schema: taskIdParam }) taskId: string) {
    return unwrap(await this.reopenTask.execute({ taskId, ownerId }));
  }

  /** Le propriétaire seul : la commande reçoit toujours la personne connectée. */
  @Delete(':taskId')
  @HttpCode(HttpStatus.NO_CONTENT)
  @TreeAccess('owner', 'taskId')
  @ApiOperation({ operationId: 'deleteTask', summary: 'Supprimer un pas' })
  @ApiResponse({ status: 204, description: 'Pas supprimé' })
  @ApiResponse(ownerOnly)
  @ApiResponse(taskNotFound)
  async remove(
    @CurrentUser() user: AuthenticatedUserOutput,
    @Param('taskId', { schema: taskIdParam }) taskId: string,
  ): Promise<void> {
    unwrap(await this.deleteTask.execute({ taskId, ownerId: user.id }));
  }
}

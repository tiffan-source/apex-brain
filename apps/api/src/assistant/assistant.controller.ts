import type { MessageEvent } from '@nestjs/common';
import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Inject,
  Param,
  Post,
  Sse,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiProduces, ApiResponse, ApiTags } from '@nestjs/swagger';
import { SendMessageToAIWorkflow } from '@org/ai-assistant';
import type { AuthenticatedUserOutput } from '@org/auth';
import { CurrentUser, Roles } from '../auth/auth.decorators';
import { openApiErrorSchema, openApiSchema } from '../http/openapi';
import { unwrap } from '../http/result';
import { idSchema } from '../http/schemas';
import type { Observable } from 'rxjs';
import { RateLimit } from '../rate-limit/rate-limit';
import { AkariQuotaGuard } from './akari-quota.guard';
import { AssistantEventStream } from './assistant-event-stream';
import type { PermissionBody, SendMessageBody } from './assistant.schemas';
import {
  permissionSchema,
  sendMessageForbiddenSchema,
  sendMessageSchema,
  workflowStateResponseSchema,
} from './assistant.schemas';

@ApiTags('assistant')
@ApiBearerAuth()
@Controller('objectives/:objectiveId/assistant')
export class AssistantController {
  constructor(
    @Inject(SendMessageToAIWorkflow) private readonly workflow: SendMessageToAIWorkflow,
    @Inject(AssistantEventStream) private readonly stream: AssistantEventStream,
  ) {}

  /**
   * L'état du workflow (startWorkFlow + getState d'Apex) : un tour interrompu reprend, un workflow
   * qui n'a jamais servi est décrit sans être créé. À interroger pendant un tour.
   */
  @Get()
  @ApiResponse({ status: 200, schema: openApiSchema(workflowStateResponseSchema) })
  @ApiResponse({ status: 404, description: 'CONVERSATION_NOT_FOUND', schema: openApiErrorSchema() })
  async state(
    @CurrentUser() user: AuthenticatedUserOutput,
    @Param('objectiveId', { schema: idSchema }) objectiveId: string,
  ) {
    return unwrap(await this.workflow.getState(objectiveId, user.id));
  }

  /**
   * Ce que l'API annonce en direct au client, pour cet objectif (SSE) : aujourd'hui `turn.succeeded`,
   * quand Akari a répondu. Le flux ne porte pas l'état : il se lit, et se suit pendant un tour, par
   * `GET …/assistant`.
   */
  @Sse('events')
  @ApiProduces('text/event-stream')
  @ApiResponse({
    status: 200,
    description:
      'Flux `text/event-stream` : `turn.succeeded` (données : `{ replyMessageId }`), et un commentaire ' +
      '`ping` régulier',
  })
  @ApiResponse({ status: 404, description: 'CONVERSATION_NOT_FOUND', schema: openApiErrorSchema() })
  async events(
    @CurrentUser() user: AuthenticatedUserOutput,
    @Param('objectiveId', { schema: idSchema }) objectiveId: string,
  ): Promise<Observable<MessageEvent>> {
    // Avant tout flux, en JSON : `404 CONVERSATION_NOT_FOUND` si la conversation n'est pas à elle.
    unwrap(await this.workflow.getState(objectiveId, user.id));
    return this.stream.open(objectiveId, user.id);
  }

  /**
   * sendMessage : le tour démarre, la réponse arrive par l'état. Réservé aux rôles connus : un
   * compte sans rôle n'a pas accès à Akari (docs/adr/0008-roles.md). Puis le quota : la règle de
   * ses rôles, et les tours réussis déjà comptés.
   */
  @Post('messages')
  @Roles(['standard', 'premium', 'admin'])
  @UseGuards(AkariQuotaGuard)
  @RateLimit('assistant-message')
  @HttpCode(HttpStatus.ACCEPTED)
  @ApiResponse({ status: 202, schema: openApiSchema(workflowStateResponseSchema) })
  @ApiResponse({
    status: 403,
    description:
      'FORBIDDEN (aucun rôle ouvrant la route, ou aucune règle Akari pour ses rôles), ' +
      'AKARI_QUOTA_EXCEEDED (quota épuisé : `details` = `{ limit, used, window, resetsAt }`)',
    schema: openApiSchema(sendMessageForbiddenSchema),
  })
  @ApiResponse({ status: 404, description: 'CONVERSATION_NOT_FOUND', schema: openApiErrorSchema() })
  @ApiResponse({ status: 409, description: 'WORKFLOW_BUSY', schema: openApiErrorSchema() })
  async sendMessage(
    @CurrentUser() user: AuthenticatedUserOutput,
    @Param('objectiveId', { schema: idSchema }) objectiveId: string,
    @Body({ schema: sendMessageSchema }) body: SendMessageBody,
  ) {
    return unwrap(await this.workflow.sendMessage(objectiveId, user.id, body.message));
  }

  /** respondToPermission : accepter ou refuser l'outil qui attend. */
  @Post('permission')
  @HttpCode(HttpStatus.ACCEPTED)
  @ApiResponse({ status: 202, schema: openApiSchema(workflowStateResponseSchema) })
  @ApiResponse({ status: 409, description: 'NO_PENDING_PERMISSION', schema: openApiErrorSchema() })
  async respondToPermission(
    @CurrentUser() user: AuthenticatedUserOutput,
    @Param('objectiveId', { schema: idSchema }) objectiveId: string,
    @Body({ schema: permissionSchema }) body: PermissionBody,
  ) {
    return unwrap(
      await this.workflow.respondToPermission(objectiveId, user.id, body.granted, body.toolCallId),
    );
  }
}

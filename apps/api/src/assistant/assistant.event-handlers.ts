import { Inject, Injectable, Logger } from '@nestjs/common';
import { OnEvent } from '@nestjs/event-emitter';
import type { TurnFailedEvent, TurnSucceededEvent } from '@org/ai-assistant';
import { AI_ASSISTANT_EVENTS } from '@org/ai-assistant';
import { AkariAccess } from '@org/akari-access';
import { AssistantEventStream } from './assistant-event-stream';

/**
 * Ce que l'API fait des événements de l'assistant (docs/adr/0010) : des points d'entrée de l'application,
 * comme les routes d'un contrôleur. NestJS les branche au démarrage (`@OnEvent`) ; le workflow publie sans
 * savoir qu'ils existent.
 *
 * Un handler reçoit un événement et confie le travail au service qui sait le faire : aucune règle ne vit
 * ici. Son erreur est journalisée par NestJS ; elle n'atteint ni le workflow qui a publié, ni les autres
 * handlers.
 */
@Injectable()
export class AssistantEventHandlers {
  private readonly logger = new Logger('Assistant');

  constructor(
    @Inject(AkariAccess) private readonly akariAccess: AkariAccess,
    @Inject(AssistantEventStream) private readonly stream: AssistantEventStream,
  ) {}

  /**
   * Chaque tour réussi entre au journal d'usage d'Akari, sous l'id de la réponse : un tour rejoué après un
   * redémarrage est annoncé de nouveau avec le même id, et ne compte qu'une fois.
   */
  @OnEvent(AI_ASSISTANT_EVENTS.turnSucceeded)
  countAkariUsage({ payload }: TurnSucceededEvent): Promise<void> {
    return this.akariAccess.record({
      ownerId: payload.userId,
      objectiveId: payload.objectiveId,
      replyMessageId: payload.replyMessageId,
    });
  }

  /**
   * Akari a répondu : le dire au client de la personne, sur le flux de cet objectif. C'est ici que l'API
   * choisit ce qu'elle montre d'un événement : l'id du message, rien d'autre de sa charge. Un événement
   * sans handler comme celui-ci (une panne, par exemple) n'atteint jamais un client.
   */
  @OnEvent(AI_ASSISTANT_EVENTS.turnSucceeded)
  notifyClient({ id, payload }: TurnSucceededEvent): void {
    this.stream.notify(
      { userId: payload.userId, objectiveId: payload.objectiveId },
      { type: 'turn.succeeded', id, data: { replyMessageId: payload.replyMessageId } },
    );
  }

  /** Une panne de tour (IA, base…) n'arrête pas le workflow : on la journalise, avec son détail. */
  @OnEvent(AI_ASSISTANT_EVENTS.turnFailed)
  logTurnFailure({ payload }: TurnFailedEvent): void {
    this.logger.error(
      `Workflow ${payload.objectiveId}: ${payload.code} during ${payload.step}: ${payload.message}`,
    );
  }
}

import { Injectable, Logger } from '@nestjs/common';
import { OnEvent } from '@nestjs/event-emitter';
import { UNKNOWN_ERROR } from '@org/chore';
import type { ObjectiveCollaborationRemoveFailedEvent } from '@org/objective-collaboration';
import { OBJECTIVE_COLLABORATION_EVENTS } from '@org/objective-collaboration';

/** Ce que l'API fait des événements de la collaboration (docs/adr/0010). Prévenir les clients viendra ici. */
@Injectable()
export class ObjectiveCollaborationEventHandlers {
  private readonly logger = new Logger('ObjectiveCollaboration');

  /** Aucune réponse HTTP ne dit qu'un retrait a échoué : on le journalise, une panne plus fort qu'un refus. */
  @OnEvent(OBJECTIVE_COLLABORATION_EVENTS.removeFailed)
  logRemoveFailure({ payload }: ObjectiveCollaborationRemoveFailedEvent): void {
    const line = `Removal ${payload.requestId} on objective ${payload.objectiveId}: ${payload.code}: ${payload.message}`;

    if (payload.code === UNKNOWN_ERROR) this.logger.error(line);
    else this.logger.warn(line);
  }
}

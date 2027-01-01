import { Injectable, Logger } from '@nestjs/common';
import { OnEvent } from '@nestjs/event-emitter';
import { UNKNOWN_ERROR } from '@org/chore';
import type {
  ObjectiveCollaborationChangeRightFailedEvent,
  ObjectiveCollaborationLeaveFailedEvent,
  ObjectiveCollaborationRemoveFailedEvent,
} from '@org/objective-collaboration';
import { OBJECTIVE_COLLABORATION_EVENTS } from '@org/objective-collaboration';

/** Ce que l'API fait des événements de la collaboration (docs/adr/0010). Prévenir les clients viendra ici. */
@Injectable()
export class ObjectiveCollaborationEventHandlers {
  private readonly logger = new Logger('ObjectiveCollaboration');

  @OnEvent(OBJECTIVE_COLLABORATION_EVENTS.removeFailed)
  logRemoveFailure({ payload }: ObjectiveCollaborationRemoveFailedEvent): void {
    this.logFailure('Removal', payload);
  }

  @OnEvent(OBJECTIVE_COLLABORATION_EVENTS.changeRightFailed)
  logChangeRightFailure({ payload }: ObjectiveCollaborationChangeRightFailedEvent): void {
    this.logFailure('Right change', payload);
  }

  @OnEvent(OBJECTIVE_COLLABORATION_EVENTS.leaveFailed)
  logLeaveFailure({ payload }: ObjectiveCollaborationLeaveFailedEvent): void {
    this.logFailure('Leave', payload);
  }

  /** Aucune réponse HTTP ne dit qu'une demande a échoué : on le journalise, une panne plus fort qu'un refus. */
  private logFailure(
    request: string,
    { requestId, objectiveId, code, message }: ObjectiveCollaborationLeaveFailedEvent['payload'],
  ): void {
    const line = `${request} ${requestId} on objective ${objectiveId}: ${code}: ${message}`;

    if (code === UNKNOWN_ERROR) this.logger.error(line);
    else this.logger.warn(line);
  }
}

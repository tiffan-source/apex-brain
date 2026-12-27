import { Injectable, Logger } from '@nestjs/common';
import { OnEvent } from '@nestjs/event-emitter';
import { UNKNOWN_ERROR } from '@org/chore';
import type {
  ObjectiveInvitationAcceptanceFailedEvent,
  ObjectiveInvitationFailedEvent,
} from '@org/objective-invitation';
import {
  OBJECTIVE_INVITATION_ACCEPTANCE_EVENTS,
  OBJECTIVE_INVITATION_EVENTS,
} from '@org/objective-invitation';

/** Ce que l'API fait des événements de l'invitation (docs/adr/0010). Prévenir les clients viendra ici. */
@Injectable()
export class ObjectiveInvitationEventHandlers {
  private readonly logger = new Logger('ObjectiveInvitation');

  /** Aucune réponse HTTP ne dit qu'une invitation a échoué : on le journalise, une panne plus fort qu'un refus. */
  @OnEvent(OBJECTIVE_INVITATION_EVENTS.failed)
  logFailure({ payload }: ObjectiveInvitationFailedEvent): void {
    this.log(
      payload.code,
      `Request ${payload.requestId} on objective ${payload.objectiveId}`,
      payload.message,
    );
  }

  /** Une acceptation qui échoue ne se voit pas davantage dans une réponse. */
  @OnEvent(OBJECTIVE_INVITATION_ACCEPTANCE_EVENTS.failed)
  logAcceptanceFailure({ payload }: ObjectiveInvitationAcceptanceFailedEvent): void {
    this.log(
      payload.code,
      `Acceptance ${payload.requestId} of invitation ${payload.invitationId}`,
      payload.message,
    );
  }

  private log(code: string, subject: string, message: string): void {
    const line = `${subject}: ${code}: ${message}`;

    if (code === UNKNOWN_ERROR) this.logger.error(line);
    else this.logger.warn(line);
  }
}

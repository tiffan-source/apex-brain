import { Injectable, Logger } from '@nestjs/common';
import { OnEvent } from '@nestjs/event-emitter';
import { UNKNOWN_ERROR } from '@org/chore';
import type { InvitationFailedEvent } from '@org/collaboration-invitation';
import { COLLABORATION_INVITATION_EVENTS } from '@org/collaboration-invitation';

/**
 * Les issues qui sont des pannes, et non des refus du métier : une erreur inattendue, ou l'e-mail
 * d'invitation qui ne part pas (la route en répondait `500` quand elle attendait l'invitation).
 */
const BREAKDOWNS: readonly string[] = [UNKNOWN_ERROR, 'FAIL_TO_SEND_INVITATION'];

/**
 * Ce que l'API fait des événements de l'invitation (docs/adr/0010) : des points d'entrée de l'application,
 * comme les routes d'un contrôleur. NestJS les branche au démarrage (`@OnEvent`) ; le workflow publie sans
 * savoir qu'ils existent.
 *
 * La route d'invitation répond dès que la demande est prise en compte : l'issue n'arrive qu'ici, par un
 * événement. Un handler le reçoit et confie le travail au service qui sait le faire : aucune règle ne vit
 * ici. Prévenir les clients (la personne qui a invité, l'invité) reviendra à des handlers posés à côté de
 * celui-ci, sur le flux par personne (docs/adr/0014).
 */
@Injectable()
export class CollaborationEventHandlers {
  private readonly logger = new Logger('Invitation');

  /**
   * Une invitation qui n'aboutit pas ne se voit dans aucune réponse HTTP : on la journalise. Une panne est
   * une erreur (une erreur inattendue y laisse son détail technique ; celui de l'e-mail qui ne part pas,
   * son adaptateur l'a journalisé) ; un refus est une réponse du métier, notée sans alarme.
   */
  @OnEvent(COLLABORATION_INVITATION_EVENTS.invitationFailed)
  logInvitationFailure({ payload }: InvitationFailedEvent): void {
    const line =
      `Invitation request ${payload.requestId} on objective ${payload.objectiveId}: ` +
      `${payload.code} during ${payload.step}: ${payload.message}`;

    if (BREAKDOWNS.includes(payload.code)) this.logger.error(line);
    else this.logger.warn(line);
  }
}

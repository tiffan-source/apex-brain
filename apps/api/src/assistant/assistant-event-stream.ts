import type { BeforeApplicationShutdown, MessageEvent } from '@nestjs/common';
import { Inject, Injectable } from '@nestjs/common';
import { SendMessageToAIWorkflow } from '@org/ai-assistant';
import type { Observable } from 'rxjs';
import { filter, interval, map, merge, of, ReplaySubject, Subject, takeUntil } from 'rxjs';
import { unwrap } from '../http/result';

/** Un commentaire régulier, pour que les proxys ne coupent pas une connexion restée silencieuse. */
const HEARTBEAT_MS = 25_000;

/** Ce qu'un client attend avant de se reconnecter, en millisecondes (champ `retry` du SSE). */
const RECONNECT_AFTER_MS = 3_000;

/** À qui va une notification : la personne, et celui de ses objectifs dont elle suit le flux. */
export type AssistantNotificationRecipient = {
  userId: string;
  objectiveId: string;
};

/**
 * Ce que le flux dit à un client : le contrat du frontend (docs/api.md), et rien d'autre. Un événement de
 * l'application n'y passe jamais tel quel : le handler qui le reçoit choisit ce qu'il en montre.
 */
export type AssistantNotification = {
  /** Le nom de l'événement SSE : Akari a répondu. */
  type: 'turn.succeeded';
  id: string;
  data: { replyMessageId: string };
};

/**
 * Le flux SSE de l'assistant (docs/adr/0010) : les clients s'y abonnent, objectif par objectif, et y
 * reçoivent les notifications que l'application leur adresse (`notify`). Chaque flux ne porte que celles
 * de sa propriétaire, pour son objectif. L'état de l'assistant n'y passe pas : il se lit par
 * `GET …/assistant`.
 *
 * Le flux ne consomme aucun événement de l'application : c'est un handler (`AssistantEventHandlers`) qui
 * décide d'en faire une notification, et pour qui.
 */
@Injectable()
export class AssistantEventStream implements BeforeApplicationShutdown {
  /** Les notifications à remettre, tous clients confondus : chaque flux n'en garde que les siennes. */
  private readonly notifications = new Subject<{
    recipient: AssistantNotificationRecipient;
    notification: AssistantNotification;
  }>();

  /** L'arrêt du serveur : il termine les flux ouverts, et ceux qu'on ouvrirait encore. */
  private readonly shutdown = new ReplaySubject<void>(1);

  constructor(@Inject(SendMessageToAIWorkflow) private readonly workflow: SendMessageToAIWorkflow) {}

  /**
   * À l'arrêt, avant que le serveur ne ferme ses connexions : les flux ouverts se terminent (le serveur
   * attendrait sinon que chaque client se déconnecte) ; le client se reconnecte, à l'instance qui le
   * remplace.
   */
  beforeApplicationShutdown(): void {
    this.shutdown.next();
  }

  /** Vrai tant qu'au moins un client suit un flux : un flux fermé ne laisse rien derrière lui. */
  get hasOpenStreams(): boolean {
    return this.notifications.observed;
  }

  /** Adresser une notification au client d'une personne, s'il suit le flux de cet objectif. */
  notify(recipient: AssistantNotificationRecipient, notification: AssistantNotification): void {
    this.notifications.next({ recipient, notification });
  }

  /** Lève `CONVERSATION_NOT_FOUND` avant d'ouvrir le flux quand l'objectif n'est pas à elle. */
  async open(objectiveId: string, userId: string): Promise<Observable<MessageEvent>> {
    unwrap(await this.workflow.getState(objectiveId, userId));

    const forThisClient = this.notifications.pipe(
      filter(({ recipient }) => recipient.userId === userId && recipient.objectiveId === objectiveId),
      map(({ notification: { type, id, data } }): MessageEvent => ({ type, id, data })),
    );
    const heartbeat = interval(HEARTBEAT_MS).pipe(map((): MessageEvent => ({ comment: 'ping' })));
    // Dès l'ouverture, une fois le flux abonné aux notifications : le délai de reconnexion, sans événement.
    const opening = of<MessageEvent>({ comment: 'open', retry: RECONNECT_AFTER_MS });

    return merge(forThisClient, heartbeat, opening).pipe(takeUntil(this.shutdown));
  }
}

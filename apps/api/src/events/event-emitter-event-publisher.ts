import { Inject, Injectable } from '@nestjs/common';
import { EventEmitter2 } from '@nestjs/event-emitter';
import type { BusEvent } from '@org/event-bus';
import { EventPublisher } from '@org/event-bus';

/**
 * La publication par l'émetteur d'événements de NestJS (`@nestjs/event-emitter`) : l'événement est remis,
 * sous son type, aux handlers `@OnEvent` de ce processus.
 *
 * Rien n'est gardé ni rejoué : un événement sans handler est perdu, et il ne sort pas de ce processus
 * (une autre instance de l'API ne le reçoit pas).
 */
@Injectable()
export class EventEmitterEventPublisher extends EventPublisher {
  constructor(@Inject(EventEmitter2) private readonly emitter: EventEmitter2) {
    super();
  }

  /**
   * L'émetteur appelle les handlers de ce type. La publication n'attend pas ce qu'ils font, et ne reçoit pas
   * leurs erreurs.
   */
  async publish(event: BusEvent): Promise<void> {
    this.emitter.emit(event.type, event);
  }
}

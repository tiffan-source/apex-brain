import { Global, Module } from '@nestjs/common';
import { EventEmitterModule } from '@nestjs/event-emitter';
import { EventPublisher } from '@org/event-bus';
import { EventEmitterEventPublisher } from './event-emitter-event-publisher';

/**
 * Les événements de l'application (docs/adr/0010). Qui publie passe par le contrat `EventPublisher` ; qui
 * consomme déclare ses handlers avec `@OnEvent`, comme un contrôleur déclare ses routes : NestJS les
 * branche au démarrage et les retire à l'arrêt.
 *
 * C'est le seul endroit qui choisit le transport : l'émetteur d'événements de NestJS, dans le processus,
 * pour une API qui tourne sur une seule instance.
 */
@Global()
@Module({
  imports: [EventEmitterModule.forRoot()],
  providers: [{ provide: EventPublisher, useClass: EventEmitterEventPublisher }],
  exports: [EventPublisher],
})
export class EventsModule {}

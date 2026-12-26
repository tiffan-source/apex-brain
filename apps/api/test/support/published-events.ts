import type { INestApplication } from '@nestjs/common';
import { EventEmitter2 } from '@nestjs/event-emitter';
import type { BusEvent } from '@org/event-bus';

/** Garder les événements de ce type que l'application publie, comme le ferait un de ses handlers. */
export function recordEvents<TEvent extends BusEvent>(app: INestApplication, type: TEvent['type']): TEvent[] {
  const events: TEvent[] = [];
  app.get(EventEmitter2).on(type, (event: TEvent) => events.push(event));
  return events;
}

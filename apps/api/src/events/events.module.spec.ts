import { Injectable, Logger } from '@nestjs/common';
import { OnEvent } from '@nestjs/event-emitter';
import { Test } from '@nestjs/testing';
import type { BusEvent } from '@org/event-bus';
import { EventPublisher } from '@org/event-bus';
import { EventsModule } from './events.module';

/** Des handlers comme l'application en déclare : NestJS les branche, personne ne les enregistre à la main. */
@Injectable()
class Handlers {
  readonly received: BusEvent[] = [];
  /** Le travail d'un handler lent : le test le laisse finir quand il veut. */
  finish: () => void = () => undefined;
  finished = false;

  @OnEvent('test.thing.happened')
  onThingHappened(event: BusEvent): void {
    this.received.push(event);
  }

  @OnEvent('test.slow.work')
  async onSlowWork(): Promise<void> {
    await new Promise<void>((resolve) => (this.finish = resolve));
    this.finished = true;
  }

  @OnEvent('test.thing.broke')
  onThingBroke(): never {
    throw new Error('handler en panne');
  }

  @OnEvent('test.thing.broke')
  onThingBrokeToo(event: BusEvent): void {
    this.received.push(event);
  }
}

describe('EventsModule', () => {
  const start = async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [EventsModule],
      providers: [Handlers],
    }).compile();
    const app = moduleRef.createNestApplication({ logger: false });
    await app.init();
    return { app, publisher: app.get(EventPublisher), handlers: app.get(Handlers) };
  };

  it('remet un événement publié, tel quel, aux handlers `@OnEvent` de son type, et à eux seuls', async () => {
    const { app, publisher, handlers } = await start();
    const event = { id: 'event-1', type: 'test.thing.happened', payload: { objectiveId: 'o1' } };

    await publisher.publish(event);
    await publisher.publish({ id: 'event-2', type: 'test.thing.ignored', payload: {} });

    expect(handlers.received).toEqual([event]);
    await app.close();
  });

  it("n'attend pas ce que les handlers font de l'événement", async () => {
    const { app, publisher, handlers } = await start();

    await publisher.publish({ id: 'event-1', type: 'test.slow.work', payload: {} });

    // La publication a résolu, le handler travaille encore.
    expect(handlers.finished).toBe(false);
    handlers.finish();
    await vi.waitFor(() => expect(handlers.finished).toBe(true));
    await app.close();
  });

  it("ne reçoit pas l'erreur d'un handler : NestJS la journalise, les autres handlers sont servis", async () => {
    const logged = vi.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
    const { app, publisher, handlers } = await start();
    const event = { id: 'event-1', type: 'test.thing.broke', payload: {} };

    await expect(publisher.publish(event)).resolves.toBeUndefined();

    expect(handlers.received).toEqual([event]);
    await vi.waitFor(() => expect(logged).toHaveBeenCalledWith('handler en panne', expect.any(String)));
    logged.mockRestore();
    await app.close();
  });

  it("ne remet plus rien une fois l'application arrêtée : NestJS a retiré les handlers", async () => {
    const { app, publisher, handlers } = await start();
    await app.close();

    await publisher.publish({ id: 'event-1', type: 'test.thing.happened', payload: {} });

    expect(handlers.received).toEqual([]);
  });
});

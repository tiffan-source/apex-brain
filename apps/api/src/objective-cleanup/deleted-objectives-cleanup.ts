import type { OnApplicationBootstrap, OnApplicationShutdown } from '@nestjs/common';
import { Inject, Injectable, Logger } from '@nestjs/common';
import { SendMessageToAIWorkflow } from '@org/ai-assistant';
import { Authorization } from '@org/authorization';
import { DeletedObjectives } from '@org/objective';

/** À quelle fréquence chercher des objectifs supprimés à nettoyer. */
const CLEANUP_INTERVAL_MS = 60_000;

/**
 * Efface, en arrière-plan, ce qu'un objectif supprimé laisse hors de la base : ses relations dans OpenFGA et l'état
 * de son assistant (docs/adr/0018-nettoyage-en-arriere-plan-des-objectifs-supprimes.md).
 *
 * La base note chaque suppression, et sa ligne ne part qu'une fois tout effacé : une panne ou un arrêt du serveur
 * laisse la ligne, et le passage suivant recommence. Chaque effacement peut donc être rejoué.
 */
@Injectable()
export class DeletedObjectivesCleanup implements OnApplicationBootstrap, OnApplicationShutdown {
  private readonly logger = new Logger('DeletedObjectivesCleanup');
  private timer?: NodeJS.Timeout;
  private running?: Promise<void>;
  private stopped = false;

  constructor(
    @Inject(DeletedObjectives) private readonly deletedObjectives: DeletedObjectives,
    @Inject(Authorization) private readonly authorization: Authorization,
    @Inject(SendMessageToAIWorkflow) private readonly assistant: SendMessageToAIWorkflow,
  ) {}

  /** Le premier passage part sans être attendu : une panne ne doit ni retarder ni empêcher le démarrage. */
  onApplicationBootstrap(): void {
    void this.run();
    this.timer = setInterval(() => void this.run(), CLEANUP_INTERVAL_MS);
    this.timer.unref();
  }

  /** À l'arrêt, l'objectif en cours se termine ; les autres attendent le démarrage suivant. */
  async onApplicationShutdown(): Promise<void> {
    this.stopped = true;
    clearInterval(this.timer);
    await this.running;
  }

  /** Un passage. Un seul à la fois : en demander un autre pendant ce temps rend celui qui est en cours. */
  run(): Promise<void> {
    this.running ??= this.cleanAll().finally(() => (this.running = undefined));
    return this.running;
  }

  /** Ne lève jamais : une panne est journalisée, et le passage suivant réessaie. */
  private async cleanAll(): Promise<void> {
    let objectiveIds: string[];
    try {
      objectiveIds = await this.deletedObjectives.findAll();
    } catch (error) {
      this.logFailure('The deleted objectives could not be read', error);
      return;
    }

    for (const objectiveId of objectiveIds) {
      if (this.stopped) return;
      try {
        await this.clean(objectiveId);
      } catch (error) {
        this.logFailure(`Deleted objective ${objectiveId} could not be cleaned up, will retry`, error);
      }
    }
  }

  private async clean(objectiveId: string): Promise<void> {
    await this.assistant.forget(objectiveId);
    await this.authorization.deleteRelationshipsOf({ type: 'objective', id: objectiveId });
    await this.deletedObjectives.remove(objectiveId);
  }

  private logFailure(message: string, error: unknown): void {
    this.logger.error(message, error instanceof Error ? error.stack : String(error));
  }
}

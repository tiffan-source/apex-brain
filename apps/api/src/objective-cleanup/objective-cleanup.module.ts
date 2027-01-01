import { Module } from '@nestjs/common';
import { AssistantModule } from '../assistant/assistant.module';
import { DeletedObjectivesCleanup } from './deleted-objectives-cleanup';

/** Ce qui reste à effacer après la suppression d'un objectif, en arrière-plan (docs/adr/0018). Aucune route. */
@Module({ imports: [AssistantModule], providers: [DeletedObjectivesCleanup] })
export class ObjectiveCleanupModule {}

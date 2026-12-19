import type { DynamicModule } from '@nestjs/common';
import { Module } from '@nestjs/common';
import { APP_FILTER, APP_GUARD, APP_PIPE } from '@nestjs/core';
import { ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';
import { AssistantModule } from './assistant/assistant.module';
import { AuthGuard } from './auth/auth.guard';
import { AuthModule } from './auth/auth.module';
import { RolesGuard } from './auth/roles.guard';
import { CollaborationModule } from './collaboration/collaboration.module';
import { ConfigurationModule } from './config/configuration.module';
import type { Environment } from './config/environment';
import { APP_ENVIRONMENT } from './config/environment';
import { ConversationModule } from './conversation/conversation.module';
import { EventsModule } from './events/events.module';
import { HealthController } from './health/health.controller';
import { ApiExceptionFilter } from './http/api-exception.filter';
import { createValidationPipe } from './http/validation.pipe';
import { ObjectivesModule } from './objectives/objectives.module';
import { throttlerOptions } from './rate-limit/rate-limit';
import { TreeAccessGuard } from './tree-access/tree-access.guard';
import { TreeAccessModule } from './tree-access/tree-access.module';

export type AppModuleOptions = {
  environment: Environment;
  /**
   * Le module qui fournit les ports (`adapters/ports.ts`) : Supabase, Gemini, Firestore et Resend en
   * production (`ProductionAdaptersModule`), des doublures en mémoire dans les tests.
   */
  adapters: DynamicModule;
};

@Module({})
export class AppModule {
  static register(options: AppModuleOptions): DynamicModule {
    return {
      module: AppModule,
      imports: [
        ConfigurationModule.register(options.environment),
        options.adapters,
        EventsModule,
        ThrottlerModule.forRootAsync({
          inject: [APP_ENVIRONMENT],
          useFactory: (environment: Environment) => throttlerOptions(environment),
        }),
        AuthModule,
        TreeAccessModule,
        ObjectivesModule,
        CollaborationModule,
        ConversationModule,
        AssistantModule,
      ],
      controllers: [HealthController],
      providers: [
        // L'ordre compte : la garde d'authentification identifie la personne, la garde des rôles
        // vérifie qu'elle peut ouvrir la route, puis la limitation de débit compte ses requêtes (par
        // personne plutôt que par adresse IP). Vient enfin le droit sur l'arbre visé, qui coûte une
        // lecture : une requête déjà refusée ne la paie pas.
        { provide: APP_GUARD, useClass: AuthGuard },
        { provide: APP_GUARD, useClass: RolesGuard },
        { provide: APP_GUARD, useClass: ThrottlerGuard },
        { provide: APP_GUARD, useClass: TreeAccessGuard },
        { provide: APP_FILTER, useClass: ApiExceptionFilter },
        { provide: APP_PIPE, useFactory: createValidationPipe },
      ],
    };
  }
}

import type { DynamicModule } from '@nestjs/common';
import { Module } from '@nestjs/common';
import { APP_FILTER, APP_GUARD, APP_PIPE } from '@nestjs/core';
import { ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';
import { AssistantModule } from './assistant/assistant.module';
import { AuthGuard } from './auth/auth.guard';
import { AuthModule } from './auth/auth.module';
import { RolesGuard } from './auth/roles.guard';
import { AuthorizationGuard } from './authorization/authorization.guard';
import { ConfigurationModule } from './config/configuration.module';
import type { Environment } from './config/environment';
import { APP_ENVIRONMENT } from './config/environment';
import { ConversationModule } from './conversation/conversation.module';
import { EventsModule } from './events/events.module';
import { HealthController } from './health/health.controller';
import { ApiExceptionFilter } from './http/api-exception.filter';
import { createValidationPipe } from './http/validation.pipe';
import { ObjectiveCleanupModule } from './objective-cleanup/objective-cleanup.module';
import { ObjectiveCollaborationModule } from './objective-collaboration/objective-collaboration.module';
import { ObjectiveInvitationModule } from './objective-invitation/objective-invitation.module';
import { ObjectivesModule } from './objectives/objectives.module';
import { throttlerOptions } from './rate-limit/rate-limit';

export type AppModuleOptions = {
  environment: Environment;
  /**
   * Le module qui fournit les ports (`adapters/ports.ts`) : Supabase, Gemini, Firestore et OpenFGA en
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
        ObjectivesModule,
        ObjectiveInvitationModule,
        ObjectiveCollaborationModule,
        ObjectiveCleanupModule,
        ConversationModule,
        AssistantModule,
      ],
      controllers: [HealthController],
      providers: [
        // L'ordre compte : la garde d'authentification identifie la personne, la garde des rôles
        // vérifie qu'elle peut ouvrir la route, puis la limitation de débit compte ses requêtes (par
        // personne plutôt que par adresse IP). La garde d'autorisation vient en dernier : elle
        // interroge OpenFGA, qu'une requête au-delà de la limite ne doit pas atteindre.
        { provide: APP_GUARD, useClass: AuthGuard },
        { provide: APP_GUARD, useClass: RolesGuard },
        { provide: APP_GUARD, useClass: ThrottlerGuard },
        { provide: APP_GUARD, useClass: AuthorizationGuard },
        { provide: APP_FILTER, useClass: ApiExceptionFilter },
        { provide: APP_PIPE, useFactory: createValidationPipe },
      ],
    };
  }
}

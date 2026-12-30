import { Module } from '@nestjs/common';
import { CollaborationRepository, LeaveSharedResourceUsecase } from '@org/collaboration';
import { ObjectiveCollaborationController } from './objective-collaboration.controller';

/** Le domaine collaboration : ses commandes, assemblées sur son port (fourni par les adaptateurs). */
@Module({
  controllers: [ObjectiveCollaborationController],
  providers: [
    {
      provide: LeaveSharedResourceUsecase,
      useFactory: (repository: CollaborationRepository) => new LeaveSharedResourceUsecase(repository),
      inject: [CollaborationRepository],
    },
  ],
})
export class CollaborationModule {}

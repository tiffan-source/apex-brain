import { Collaboration, SharedResource } from '../models/collaboration';
import { CollaborationRepository } from '../protocols/collaboration.repository';

const sameResource = (a: SharedResource, b: SharedResource): boolean => a.type === b.type && a.id === b.id;

/** Comme l'adaptateur : une ressource est son type et son id, et effacer ce qui n'existe plus ne change rien. */
export class InMemoryCollaborationRepository extends CollaborationRepository {
  /** Les collaborations enregistrées : un test y pose les siennes. */
  readonly collaborations: Collaboration[] = [];

  /** À qui est chaque ressource : un test y pose ses propriétaires. */
  readonly owners: { ownerId: string; resource: SharedResource }[] = [];

  async isOwner(userId: string, resource: SharedResource): Promise<boolean> {
    return this.owners.some((owner) => owner.ownerId === userId && sameResource(owner.resource, resource));
  }

  async find(userId: string, resource: SharedResource): Promise<Collaboration | null> {
    return (
      this.collaborations.find(
        (collaboration) =>
          collaboration.collaboratorId === userId && sameResource(collaboration.resource, resource),
      ) ?? null
    );
  }

  async delete({ collaboratorId, resource }: Collaboration): Promise<void> {
    const index = this.collaborations.findIndex(
      (collaboration) =>
        collaboration.collaboratorId === collaboratorId && sameResource(collaboration.resource, resource),
    );
    if (index !== -1) this.collaborations.splice(index, 1);
  }
}

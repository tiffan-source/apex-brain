import { ObjectiveAccess, ObjectivePermission } from '../protocols/objective-access';

/**
 * L'accès aux objectifs en mémoire, avec la règle du modèle OpenFGA (`libs/openfga/model.fga`) : pour les
 * tests, et pour l'API tant qu'OpenFGA n'est pas configuré. Sans propriétaire posé, personne n'a accès à rien.
 */
export class InMemoryObjectiveAccess extends ObjectiveAccess {
  private readonly owners = new Map<string, string>();

  /** Poser la relation de propriété d'un objectif. */
  setOwner(objectiveId: string, personId: string): void {
    this.owners.set(objectiveId, personId);
  }

  async allows(personId: string, _permission: ObjectivePermission, objectiveId: string): Promise<boolean> {
    return this.owners.get(objectiveId) === personId;
  }

  async participants(objectiveId: string): Promise<string[]> {
    const owner = this.owners.get(objectiveId);
    return owner === undefined ? [] : [owner];
  }
}

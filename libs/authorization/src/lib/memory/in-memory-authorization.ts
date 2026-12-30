import {
  Authorization,
  CheckRequest,
  ListUsersRequest,
  Relationship,
  Resource,
} from '../protocols/authorization';

/**
 * L'autorisation en mémoire : elle ne connaît aucune règle, seulement ce qu'on lui a accordé. Pour les tests, et
 * pour l'API tant qu'OpenFGA n'est pas configuré : rien n'est alors accordé, et tout est refusé.
 */
export class InMemoryAuthorization extends Authorization {
  private granted: CheckRequest[] = [];

  /** Accorder une relation, telle quelle : rien d'autre n'en est déduit. */
  grant(request: CheckRequest): void {
    this.granted.push(request);
  }

  /** Aucune règle ici : la relation est gardée, mais aucune permission n'en découle. */
  async writeRelationship(relationship: Relationship): Promise<void> {
    if (!(await this.check(relationship))) this.grant(relationship);
  }

  async deleteRelationship({ userId, relation, resource: { type, id } }: Relationship): Promise<void> {
    this.granted = this.granted.filter(
      (grant) =>
        grant.userId !== userId ||
        grant.relation !== relation ||
        grant.resource.type !== type ||
        grant.resource.id !== id,
    );
  }

  async deleteRelationshipsOf({ type, id }: Resource): Promise<void> {
    this.granted = this.granted.filter(({ resource }) => resource.type !== type || resource.id !== id);
  }

  async check({ userId, ...asked }: CheckRequest): Promise<boolean> {
    return (await this.listUsers(asked)).includes(userId);
  }

  async listUsers({ relation, resource: { type, id } }: ListUsersRequest): Promise<string[]> {
    return this.granted
      .filter(
        (grant) => grant.relation === relation && grant.resource.type === type && grant.resource.id === id,
      )
      .map(({ userId }) => userId);
  }
}

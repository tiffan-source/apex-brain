import { Authorization, CheckRequest, ListUsersRequest, Relationship } from '@org/authorization';
import {
  ClientWriteRequestOnDuplicateWrites,
  ClientWriteRequestOnMissingDeletes,
  CredentialsMethod,
  ErrorCode,
  FgaApiValidationError,
  OpenFgaClient,
} from '@openfga/sdk';

export type OpenFgaConfig = {
  apiUrl: string;
  /** Le magasin qui garde les relations d'Apex. */
  storeId: string;
  /** La version du modèle (`libs/openfga/model.fga`) à appliquer : en écrire une autre ne change pas celle-ci. */
  modelId: string;
  /** La clé que le serveur attend, s'il en attend une. */
  apiToken?: string;
};

/**
 * La forme d'un id dans Apex. À un id qu'il ne sait pas lire (une espace, `#`, `:`…), OpenFGA répond par une
 * erreur ; il ne désigne pourtant qu'une ressource, ou une personne, qui n'existe pas.
 */
const APEX_ID = /^[\w-]{1,200}$/;

/** L'autorisation, décidée par OpenFGA d'après son modèle et les relations qu'il garde. */
export class OpenFgaAuthorization extends Authorization {
  private readonly client: OpenFgaClient;

  constructor({ apiUrl, storeId, modelId, apiToken }: OpenFgaConfig) {
    super();
    this.client = new OpenFgaClient({
      apiUrl,
      storeId,
      authorizationModelId: modelId,
      credentials: apiToken ? { method: CredentialsMethod.ApiToken, config: { token: apiToken } } : undefined,
    });
  }

  async check({ userId, relation, resource }: CheckRequest): Promise<boolean> {
    if (!APEX_ID.test(resource.id) || !APEX_ID.test(userId)) return false;

    const { allowed } = await this.client.check({
      user: `user:${userId}`,
      relation,
      object: `${resource.type}:${resource.id}`,
    });

    return allowed === true;
  }

  async listUsers({ relation, resource }: ListUsersRequest): Promise<string[]> {
    const { users } = await this.client.listUsers({
      object: resource,
      relation,
      user_filters: [{ type: 'user' }],
    });

    return users.flatMap(({ object }) => (object ? [object.id] : []));
  }

  async writeRelationship(relationship: Relationship): Promise<void> {
    await this.client.writeTuples(
      [toTuple(relationship)],
      // Le SDK réessaie après une coupure : la relation peut alors être déjà enregistrée.
      { conflict: { onDuplicateWrites: ClientWriteRequestOnDuplicateWrites.Ignore } },
    );
  }

  deleteRelationship(relationship: Relationship): Promise<void> {
    return this.deleteRelationships([relationship]);
  }

  async deleteRelationships(relationships: Relationship[]): Promise<void> {
    await this.client.deleteTuples(
      relationships.map(toTuple),
      // Le SDK réessaie après une coupure : la relation peut alors être déjà effacée.
      { conflict: { onMissingDeletes: ClientWriteRequestOnMissingDeletes.Ignore } },
    );
  }

  async replaceRelationship(relationship: Relationship, newRelation: string): Promise<boolean> {
    if (!APEX_ID.test(relationship.resource.id) || !APEX_ID.test(relationship.userId)) return false;

    try {
      await this.client.write(
        { deletes: [toTuple(relationship)], writes: [toTuple({ ...relationship, relation: newRelation })] },
        {
          conflict: {
            // C'est ce refus qui dit que la relation à remplacer n'existe pas, ou plus.
            onMissingDeletes: ClientWriteRequestOnMissingDeletes.Error,
            onDuplicateWrites: ClientWriteRequestOnDuplicateWrites.Ignore,
          },
        },
      );
      return true;
    } catch (error) {
      if (
        error instanceof FgaApiValidationError &&
        error.apiErrorCode === ErrorCode.WriteFailedDueToInvalidInput
      ) {
        return false;
      }
      throw error;
    }
  }
}

/** Une relation d'Apex, telle qu'OpenFGA la garde. */
const toTuple = ({ userId, relation, resource }: Relationship) => ({
  user: `user:${userId}`,
  relation,
  object: `${resource.type}:${resource.id}`,
});

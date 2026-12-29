import { Authorization, CheckRequest, ListUsersRequest, Relationship } from '@org/authorization';
import {
  ClientWriteRequestOnDuplicateWrites,
  ClientWriteRequestOnMissingDeletes,
  CredentialsMethod,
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
 * erreur ; il ne désigne pourtant qu'une ressource qui n'existe pas.
 */
const RESOURCE_ID = /^[\w-]{1,200}$/;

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
    if (!RESOURCE_ID.test(resource.id)) return false;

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

  async writeRelationship({ userId, relation, resource }: Relationship): Promise<void> {
    await this.client.writeTuples(
      [{ user: `user:${userId}`, relation, object: `${resource.type}:${resource.id}` }],
      // Le SDK réessaie après une coupure : la relation peut alors être déjà enregistrée.
      { conflict: { onDuplicateWrites: ClientWriteRequestOnDuplicateWrites.Ignore } },
    );
  }

  async deleteRelationship({ userId, relation, resource }: Relationship): Promise<void> {
    await this.client.deleteTuples(
      [{ user: `user:${userId}`, relation, object: `${resource.type}:${resource.id}` }],
      // Sans cela, OpenFGA refuse d'effacer une relation qui n'existe pas : or deux demandes peuvent se croiser,
      // et le SDK réessaie après une coupure.
      { conflict: { onMissingDeletes: ClientWriteRequestOnMissingDeletes.Ignore } },
    );
  }
}

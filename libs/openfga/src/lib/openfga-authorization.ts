import { Authorization, CheckRequest, ListUsersRequest, Relationship, Resource } from '@org/authorization';
import {
  ClientWriteRequestOnDuplicateWrites,
  ClientWriteRequestOnMissingDeletes,
  ConsistencyPreference,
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
 * erreur ; il ne désigne pourtant qu'une ressource, ou une personne, qui n'existe pas.
 */
const APEX_ID = /^[\w-]{1,200}$/;

/** Combien de relations OpenFGA rend, et efface, en une requête. */
const MAX_TUPLES = 100;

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
      // Le SDK réessaie après une coupure : la relation peut alors être déjà effacée.
      { conflict: { onMissingDeletes: ClientWriteRequestOnMissingDeletes.Ignore } },
    );
  }

  async deleteRelationshipsOf({ type, id }: Resource): Promise<void> {
    if (!APEX_ID.test(id)) return;

    // On efface ce qu'OpenFGA a enregistré, sans nommer les relations : un droit ajouté au modèle part aussi.
    // Chaque lecture reprend du début, puisque les relations déjà lues sont effacées.
    for (;;) {
      const { tuples } = await this.client.read(
        { object: `${type}:${id}` },
        { pageSize: MAX_TUPLES, consistency: ConsistencyPreference.HigherConsistency },
      );
      if (tuples.length === 0) return;

      await this.client.deleteTuples(
        tuples.map(({ key: { user, relation, object } }) => ({ user, relation, object })),
        { conflict: { onMissingDeletes: ClientWriteRequestOnMissingDeletes.Ignore } },
      );
    }
  }
}

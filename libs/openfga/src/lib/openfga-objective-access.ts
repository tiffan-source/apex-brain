import { ObjectiveAccess, ObjectivePermission } from '@org/authorization';
import { CredentialsMethod, OpenFgaClient } from '@openfga/sdk';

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
 * La forme d'un id d'objectif. À un id qu'il ne sait pas lire (une espace, `#`, `:`…), OpenFGA répond par une
 * erreur ; il ne désigne pourtant qu'un objectif qui n'existe pas.
 */
const OBJECTIVE_ID = /^[\w-]{1,200}$/;

/** L'accès aux objectifs, décidé par OpenFGA d'après son modèle et les relations qu'il garde. */
export class OpenFgaObjectiveAccess extends ObjectiveAccess {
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

  async allows(personId: string, permission: ObjectivePermission, objectiveId: string): Promise<boolean> {
    if (!OBJECTIVE_ID.test(objectiveId)) return false;

    const { allowed } = await this.client.check({
      user: `user:${personId}`,
      relation: permission,
      object: `objective:${objectiveId}`,
    });

    return allowed === true;
  }

  async participants(objectiveId: string): Promise<string[]> {
    const { users } = await this.client.listUsers({
      object: { type: 'objective', id: objectiveId },
      relation: 'owner',
      user_filters: [{ type: 'user' }],
    });

    return users.flatMap(({ object }) => (object ? [object.id] : []));
  }
}

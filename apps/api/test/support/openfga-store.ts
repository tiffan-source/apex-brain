import { readFileSync } from 'node:fs';
import { OpenFgaClient } from '@openfga/sdk';
import { transformer } from '@openfga/syntax-transformer';

/** L'adresse d'un OpenFGA de test (`http://localhost:8080`). Sans elle, les tests qui en ont besoin sont sautés. */
export const openFgaTestUrl = process.env['FGA_TEST_URL'];

const modelFile = new URL('../../../../libs/openfga/model.fga', import.meta.url);

/** Un magasin neuf dans OpenFGA, encore sans relation, avec le modèle d'Apex ou un autre, propre à un test. */
export async function createOpenFgaStore(model = readFileSync(modelFile, 'utf8')) {
  const apiUrl = openFgaTestUrl as string;
  const { id: storeId } = await new OpenFgaClient({ apiUrl }).createStore({ name: 'apex-test' });
  const store = new OpenFgaClient({ apiUrl, storeId });
  const { authorization_model_id: modelId } = await store.writeAuthorizationModel(
    transformer.transformDSLToJSONObject(model),
  );

  return {
    /** De quoi brancher `OpenFgaAuthorization` dessus. */
    config: { apiUrl, storeId, modelId },
    /** Poser et retirer des relations, comme les données que le test prépare. */
    relations: store,
    /** Les relations de ce type qu'on enregistre pour une personne ; les autres, OpenFGA les en déduit. */
    recordedRelations: async (type: string): Promise<string[]> => {
      const { authorization_model: written } = await store.readAuthorizationModel({
        authorizationModelId: modelId,
      });
      const relations = written?.type_definitions.find((definition) => definition.type === type)?.metadata
        ?.relations;
      return Object.entries(relations ?? {})
        .filter(([, { directly_related_user_types: users }]) => users?.some((user) => user.type === 'user'))
        .map(([relation]) => relation);
    },
    delete: () => store.deleteStore(),
  };
}

export type OpenFgaStore = Awaited<ReturnType<typeof createOpenFgaStore>>;

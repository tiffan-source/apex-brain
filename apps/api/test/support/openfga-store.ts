import { readFileSync } from 'node:fs';
import { OpenFgaClient } from '@openfga/sdk';
import { transformer } from '@openfga/syntax-transformer';

/** L'adresse d'un OpenFGA de test (`http://localhost:8080`). Sans elle, les tests qui en ont besoin sont sautés. */
export const openFgaTestUrl = process.env['FGA_TEST_URL'];

const modelFile = new URL('../../../../libs/openfga/model.fga', import.meta.url);

/** Un magasin neuf dans OpenFGA, avec le modèle d'Apex et encore aucune relation. */
export async function createOpenFgaStore() {
  const apiUrl = openFgaTestUrl as string;
  const { id: storeId } = await new OpenFgaClient({ apiUrl }).createStore({ name: 'apex-test' });
  const store = new OpenFgaClient({ apiUrl, storeId });
  const { authorization_model_id: modelId } = await store.writeAuthorizationModel(
    transformer.transformDSLToJSONObject(readFileSync(modelFile, 'utf8')),
  );

  return {
    /** De quoi brancher l'API dessus. */
    config: { apiUrl, storeId, modelId },
    /** Poser et retirer des relations, comme les données que le test prépare. */
    relations: store,
    delete: () => store.deleteStore(),
  };
}

export type OpenFgaStore = Awaited<ReturnType<typeof createOpenFgaStore>>;

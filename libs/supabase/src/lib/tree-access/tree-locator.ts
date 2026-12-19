import { TreeLocation, TreeLocator } from '@org/tree-access';
import { SupabaseClientDataAccess } from '../supabase-client';

/**
 * À qui est l'arbre d'un objectif, d'une étape ou d'un pas, lu dans les tables des objectifs. Le port
 * est celui du mécanisme d'accès (`libs/tree-access`), pas d'un domaine : ni les objectifs ni la
 * collaboration ne savent qu'il existe.
 *
 * Une seule lecture (`locate_objective_tree` remonte jusqu'à l'objectif principal dans la base) :
 * c'est elle que paie chaque requête sur une route qui déclare `@TreeAccess`.
 */
export class SupabaseTreeLocator implements TreeLocator {
  constructor(private readonly supabaseClient: SupabaseClientDataAccess) {}

  async locate(elementId: string): Promise<TreeLocation | null> {
    const { data, error } = await this.supabaseClient.clientInstance.rpc('locate_objective_tree', {
      p_element_id: elementId,
    });

    if (error) {
      throw new Error(`Erreur localisation dans l'arbre: ${error.message}`);
    }

    const row = data?.[0];
    return row ? { mainObjectiveId: row.main_objective_id, ownerId: row.owner_id } : null;
  }
}

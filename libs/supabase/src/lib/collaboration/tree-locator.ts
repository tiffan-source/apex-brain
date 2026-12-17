import { TreeElementKind, TreeLocation, TreeLocator } from '@org/collaboration';
import { SupabaseClientDataAccess } from '../supabase-client';

const KINDS: readonly TreeElementKind[] = ['main-objective', 'stage', 'step'];

/**
 * Où se trouve un objectif, une étape ou un pas, lu dans les tables des objectifs. Deux
 * bibliothèques lisent ces tables, chacune par son adaptateur : celle des objectifs pour l'arbre de
 * son propriétaire, la collaboration pour savoir à qui est un arbre.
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
    if (!row) return null;

    const kind = KINDS.find((candidate) => candidate === row.kind);
    if (!kind) {
      throw new Error(`Élément d'arbre inattendu: ${row.kind}`);
    }

    return {
      kind,
      mainObjectiveId: row.main_objective_id,
      mainObjectiveTitle: row.main_objective_title,
      ownerId: row.owner_id,
    };
  }
}

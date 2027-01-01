import { DeletedObjectives } from '@org/objective';
import { SupabaseClientDataAccess } from '../../supabase-client';

export class SupabaseDeletedObjectives implements DeletedObjectives {
  constructor(private readonly supabaseClient: SupabaseClientDataAccess) {}

  async findAll(): Promise<string[]> {
    const { data, error } = await this.supabaseClient.clientInstance
      .from('deleted_objectives')
      .select('objective_id')
      .order('deleted_at');

    if (error) throw new Error(`Erreur lecture objectifs supprimés: ${error.message}`);

    return data.map((row) => row.objective_id);
  }

  async remove(objectiveId: string): Promise<void> {
    const { error } = await this.supabaseClient.clientInstance
      .from('deleted_objectives')
      .delete()
      .eq('objective_id', objectiveId);

    if (error) throw new Error(`Erreur fin de nettoyage d'un objectif supprimé: ${error.message}`);
  }
}

import { IsMainObjectiveQuery, IsMainObjectiveQueryInput } from '@org/objective';
import { SupabaseClientDataAccess } from '../../supabase-client';

export class SupabaseIsMainObjectiveQuery implements IsMainObjectiveQuery {
  constructor(private readonly supabaseClient: SupabaseClientDataAccess) {}

  async execute({ objectiveId, ownerId }: IsMainObjectiveQueryInput): Promise<boolean> {
    const { data, error } = await this.supabaseClient.clientInstance
      .from('objectives')
      .select('id')
      .eq('id', objectiveId)
      .eq('user_id', ownerId)
      .is('parent_id', null)
      .maybeSingle();

    if (error) throw new Error(`Erreur lecture objectif principal: ${error.message}`);

    return data !== null;
  }
}

import { GetMainObjectiveIdQuery, GetMainObjectiveIdQueryInput } from '@org/objective';
import { SupabaseClientDataAccess } from '../../supabase-client';

export class SupabaseGetMainObjectiveIdQuery implements GetMainObjectiveIdQuery {
  constructor(private readonly supabaseClient: SupabaseClientDataAccess) {}

  private get db() {
    return this.supabaseClient.clientInstance;
  }

  async execute({ type, id }: GetMainObjectiveIdQueryInput): Promise<string | null> {
    let objectiveId = type === 'task' ? await this.holderOf(id) : id;

    // Une requête par niveau, en remontant de parent en parent.
    while (objectiveId !== null) {
      const { data, error } = await this.db
        .from('objectives')
        .select('parent_id')
        .eq('id', objectiveId)
        .maybeSingle();

      if (error) throw new Error(`Erreur lecture objectif principal: ${error.message}`);
      if (!data) return null;
      if (!data.parent_id) return objectiveId;
      objectiveId = data.parent_id;
    }
    return null;
  }

  private async holderOf(taskId: string): Promise<string | null> {
    const { data, error } = await this.db.from('tasks').select('objective_id').eq('id', taskId).maybeSingle();

    if (error) throw new Error(`Erreur lecture porteur du pas: ${error.message}`);

    return data?.objective_id ?? null;
  }
}

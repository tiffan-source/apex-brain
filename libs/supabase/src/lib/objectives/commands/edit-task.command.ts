import { EditTaskCommand, EditTaskCommandInput, Task } from '@org/objective';
import { SupabaseClientDataAccess } from '../../supabase-client';
import { TaskMapper } from '../mapper/task.mapper';

export class SupabaseEditTaskCommand implements EditTaskCommand {
  constructor(private readonly supabaseClient: SupabaseClientDataAccess) {}

  async execute({ taskId, changes }: EditTaskCommandInput): Promise<Task | null> {
    const { data, error } = await this.supabaseClient.clientInstance
      .from('tasks')
      .update(TaskMapper.toColumns(changes))
      .eq('id', taskId)
      .select('*')
      .maybeSingle();

    if (error) throw new Error(`Erreur sauvegarde tâche: ${error.message}`);

    return data ? TaskMapper.toDomain(data) : null;
  }
}

import { ObjectiveNotFoundError, Task, TaskChanges, TaskRepository } from '@org/objective';
import { SupabaseClientDataAccess } from '../../supabase-client';
import { TaskMapper } from '../mapper/task.mapper';
import { insertError, requireOwnedHolder } from './insert-under-holder';

/** Code Postgres d'une clé étrangère qui ne désigne aucune ligne. */
const FOREIGN_KEY_VIOLATION = '23503';

export class SupabaseTaskRepository implements TaskRepository {
  constructor(private readonly supabaseClient: SupabaseClientDataAccess) {}

  private get db() {
    return this.supabaseClient.clientInstance;
  }

  async insert(task: Task, objectiveId: string, ownerId: string): Promise<Task> {
    await requireOwnedHolder(this.supabaseClient, objectiveId, ownerId);

    const { data, error } = await this.db
      .from('tasks')
      .insert({ ...TaskMapper.toPersistence(task), user_id: ownerId, objective_id: objectiveId })
      .select()
      .single();

    if (error) {
      throw insertError(error, 'tasks_objective_id_fkey', objectiveId);
    }

    return TaskMapper.toDomain(data);
  }

  async getAllUserTasks(userId: string): Promise<Task[]> {
    const { data, error } = await this.db
      .from('tasks')
      .select('*')
      .eq('user_id', userId)
      .order('created_at')
      .order('id');

    if (error) {
      throw new Error(`Erreur récupération tâches: ${error.message}`);
    }

    return (data ?? []).map((row) => TaskMapper.toDomain(row));
  }

  async findById(taskId: string, ownerId: string): Promise<Task | null> {
    // `maybeSingle` : un pas introuvable rend `null` (dans Apex, `single` levait et donnait UNKNOWN_ERROR).
    const { data, error } = await this.db
      .from('tasks')
      .select('*')
      .eq('id', taskId)
      .eq('user_id', ownerId)
      .maybeSingle();

    if (error) {
      throw new Error(`Erreur récupération tâche: ${error.message}`);
    }

    return data ? TaskMapper.toDomain(data) : null;
  }

  async updateFields(taskId: string, changes: TaskChanges, ownerId: string): Promise<Task | null> {
    const { objectiveId } = changes;
    // La clé étrangère ne regarde pas à qui est l'objectif. Il ne change jamais de propriétaire :
    // le vérifier avant d'écrire suffit.
    if (objectiveId !== undefined) {
      await this.assertOwnedObjective(objectiveId, ownerId);
    }

    // Une seule instruction : deux écritures sur des champs différents du même pas tiennent toutes
    // les deux, et un pas effacé entre-temps n'est pas recréé.
    const { data, error } = await this.db
      .from('tasks')
      .update(TaskMapper.toColumns(changes))
      .eq('id', taskId)
      .eq('user_id', ownerId)
      .select('*')
      .maybeSingle();

    // Le porteur a été effacé entre la vérification et l'écriture.
    if (error?.code === FOREIGN_KEY_VIOLATION && objectiveId !== undefined) {
      throw new ObjectiveNotFoundError(objectiveId);
    }
    if (error) {
      console.error('Erreur sauvegarde tâche:', error);
      throw new Error(`Erreur sauvegarde tâche: ${error.message}`);
    }

    return data ? TaskMapper.toDomain(data) : null;
  }

  private async assertOwnedObjective(objectiveId: string, ownerId: string): Promise<void> {
    const { data, error } = await this.db
      .from('objectives')
      .select('id')
      .eq('id', objectiveId)
      .eq('user_id', ownerId)
      .maybeSingle();

    if (error) {
      throw new Error(`Erreur vérification objectif: ${error.message}`);
    }
    if (!data) {
      throw new ObjectiveNotFoundError(objectiveId);
    }
  }

  async delete(taskId: string, ownerId: string): Promise<boolean> {
    const { data, error } = await this.db
      .from('tasks')
      .delete()
      .eq('id', taskId)
      .eq('user_id', ownerId)
      .select('id');

    if (error) {
      throw new Error(`Erreur suppression tâche: ${error.message}`);
    }

    return (data?.length ?? 0) === 1;
  }
}

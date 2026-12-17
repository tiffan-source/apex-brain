import { Objective, ObjectiveChanges, ObjectiveRepository } from '@org/objective';
import { SupabaseClientDataAccess } from '../../supabase-client';
import { ObjectiveMapper } from '../mapper/objective.mapper';
import { TaskMapper, TaskRow } from '../mapper/task.mapper';
import { insertError, requireOwnedHolder } from './insert-under-holder';

export class SupabaseObjectiveRepository implements ObjectiveRepository {
  constructor(private readonly supabaseClient: SupabaseClientDataAccess) {}

  private get db() {
    return this.supabaseClient.clientInstance;
  }

  async findObjectiveWithASpecificTaskId(taskId: string, ownerId: string): Promise<Objective | null> {
    // 1. L'objectif qui porte le pas, avec tous ses pas (complets : dans Apex, `done`,
    //    `description` et `due_date` manquaient, et l'enregistrement les remettait à zéro).
    const { data, error } = await this.db
      .from('tasks')
      .select('objectives (*, tasks (*))')
      .eq('id', taskId)
      .eq('user_id', ownerId)
      .order('created_at', { referencedTable: 'objectives.tasks' })
      .order('id', { referencedTable: 'objectives.tasks' })
      .maybeSingle();

    if (error) {
      throw new Error(`Erreur récupération objectif avec tâche spécifique: ${error.message}`);
    }

    const objectiveData = data?.objectives;
    if (!objectiveData || objectiveData.user_id !== ownerId) {
      return null;
    }

    // 2. Reconstitution de l'objectif et de ses pas directs
    const objective = ObjectiveMapper.fromRowToObjective(objectiveData);
    for (const task of objectiveData.tasks as TaskRow[]) {
      objective.addTask(TaskMapper.toDomain(task));
    }

    return objective;
  }

  async insert(objective: Objective, ownerId: string): Promise<Objective> {
    const { parentId } = objective;
    if (parentId) {
      await requireOwnedHolder(this.supabaseClient, parentId, ownerId);
    }

    const { data, error } = await this.db
      .from('objectives')
      .insert(ObjectiveMapper.toPersistence(objective, ownerId))
      .select()
      .single();

    if (error) {
      throw insertError(error, 'objectives_parent_id_fkey', parentId ?? objective.id);
    }

    return ObjectiveMapper.fromRowToObjective(data);
  }

  async updateFields(id: string, changes: ObjectiveChanges, ownerId: string): Promise<Objective | null> {
    const columns = ObjectiveMapper.toColumns(changes);

    // Une seule instruction : les colonnes nommées, sur la ligne de ce propriétaire. PostgREST ne
    // rend rien à une mise à jour sans colonne : on lit alors la ligne.
    const query =
      Object.keys(columns).length > 0
        ? this.db.from('objectives').update(columns).eq('id', id).eq('user_id', ownerId).select()
        : this.db.from('objectives').select().eq('id', id).eq('user_id', ownerId);
    const { data, error } = await query.maybeSingle();

    if (error) {
      console.error(`Erreur lors de la modification de l'objectif ${id}:`, error);
      throw new Error(`Erreur modification objectif: ${error.message}`);
    }

    return data ? ObjectiveMapper.fromRowToObjective(data) : null;
  }

  async findById(id: string, ownerId: string): Promise<Objective | null> {
    // 1. Récupération récursive de l'objectif et de tous ses sous-objectifs, pour ce propriétaire
    const { data: flatObjectives, error: objectiveError } = await this.db
      .rpc('get_objective_subtree', { p_id: id })
      .eq('user_id', ownerId)
      .order('created_at')
      .order('id');

    if (objectiveError) {
      throw new Error(`Erreur récupération sous-arbre: ${objectiveError.message}`);
    }

    if (!flatObjectives || !flatObjectives.some((row) => row.id === id)) {
      return null;
    }

    // 2. Toutes les tâches de l'arbre en une seule requête
    const { data: flatTasks, error: taskError } = await this.db
      .from('tasks')
      .select('*')
      .in(
        'objective_id',
        flatObjectives.map((row) => row.id),
      )
      .eq('user_id', ownerId)
      .order('created_at')
      .order('id');

    if (taskError) {
      throw new Error(`Erreur récupération tâches: ${taskError.message}`);
    }

    // 3. Reconstitution des classes Domaine et de l'arborescence
    return ObjectiveMapper.toDomain(flatObjectives, flatTasks ?? [], id);
  }

  async findMainObjectiveId(elementId: string, ownerId: string): Promise<string | null> {
    const { data: task, error } = await this.db
      .from('tasks')
      .select('objective_id')
      .eq('id', elementId)
      .eq('user_id', ownerId)
      .maybeSingle();

    if (error) {
      throw new Error(`Erreur récupération pas: ${error.message}`);
    }

    // Une requête par niveau, en remontant de parent en parent.
    let id = task?.objective_id ?? elementId;
    for (;;) {
      const { data: row, error: objectiveError } = await this.db
        .from('objectives')
        .select('parent_id')
        .eq('id', id)
        .eq('user_id', ownerId)
        .maybeSingle();

      if (objectiveError) {
        throw new Error(`Erreur récupération objectif principal: ${objectiveError.message}`);
      }
      if (!row) return null;
      if (!row.parent_id) return id;
      id = row.parent_id;
    }
  }

  async delete(id: string, ownerId: string): Promise<boolean> {
    // La base emporte le reste (`ON DELETE CASCADE`) : étapes, pas, conversation et messages.
    const { data, error } = await this.db
      .from('objectives')
      .delete()
      .eq('id', id)
      .eq('user_id', ownerId)
      .select('id');

    if (error) {
      throw new Error(`Erreur suppression objectif: ${error.message}`);
    }

    return (data?.length ?? 0) === 1;
  }
}

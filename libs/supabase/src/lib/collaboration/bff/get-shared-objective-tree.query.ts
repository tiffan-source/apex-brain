import {
  GetSharedObjectiveTreeInput,
  GetSharedObjectiveTreeOutput,
  GetSharedObjectiveTreeQuery,
  SharedObjectiveShare,
} from '@org/collaboration/bff';
import { SupabaseClientDataAccess } from '../../supabase-client';
import { toRight } from '../collaboration.mapper';
import { fetchAccountNames } from '../accounts';
import { buildSharedObjectiveTree } from './build-shared-objective-tree';

/**
 * BFF : les objectifs partagés avec une personne, chacun avec tout son arbre, son droit et son
 * propriétaire. Trois lectures filtrées sur le collaborateur (ses collaborations, les objectifs et
 * les étapes de ces arbres, leurs pas), puis les comptes des propriétaires ; emboîté ici. `done`
 * est rendu tel qu'il est en base, sans calcul.
 */
export class SupabaseGetSharedObjectiveTreeQuery implements GetSharedObjectiveTreeQuery {
  constructor(private readonly supabaseClient: SupabaseClientDataAccess) {}

  async execute(input: GetSharedObjectiveTreeInput): Promise<GetSharedObjectiveTreeOutput> {
    const db = this.supabaseClient.clientInstance;

    // Un tri stable (création, puis id), sans valeur métier : l'affichage ne saute pas d'une lecture à l'autre.
    const [collaborationsResult, objectivesResult, tasksResult] = await Promise.all([
      db.from('objective_collaborations').select('objective_id, right').eq('user_id', input.collaboratorId),
      db.rpc('get_shared_objectives', { p_user_id: input.collaboratorId }).order('created_at').order('id'),
      db.rpc('get_shared_tasks', { p_user_id: input.collaboratorId }).order('created_at').order('id'),
    ]);

    if (collaborationsResult.error) {
      throw new Error(`Erreur récupération collaborations: ${collaborationsResult.error.message}`);
    }

    if (objectivesResult.error) {
      throw new Error(`Erreur récupération objectifs partagés: ${objectivesResult.error.message}`);
    }

    if (tasksResult.error) {
      throw new Error(`Erreur récupération pas partagés: ${tasksResult.error.message}`);
    }

    const objectives = objectivesResult.data ?? [];
    const ownerOf = new Map(objectives.filter((row) => !row.parent_id).map((row) => [row.id, row.user_id]));
    const owners = await fetchAccountNames(this.supabaseClient, [...ownerOf.values()]);

    const shares = new Map<string, SharedObjectiveShare>();
    for (const collaboration of collaborationsResult.data) {
      const owner = owners.get(ownerOf.get(collaboration.objective_id) ?? '');
      if (owner) {
        shares.set(collaboration.objective_id, {
          right: toRight(collaboration.right),
          owner: { name: owner.name, email: owner.email },
        });
      }
    }

    return buildSharedObjectiveTree(
      objectives.map((row) => ({
        id: row.id,
        title: row.title,
        description: row.description ?? '',
        why: row.why ?? '',
        dueDate: row.due_date ? new Date(row.due_date) : null,
        done: row.done,
        parentId: row.parent_id,
      })),
      (tasksResult.data ?? []).map((row) => ({
        id: row.id,
        title: row.title,
        importance: row.importance,
        urgency: row.urgency,
        done: row.done,
        objectiveId: row.objective_id,
      })),
      shares,
    );
  }
}

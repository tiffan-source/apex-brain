import {
  GetParticipantsInput,
  GetParticipantsOutput,
  GetParticipantsQuery,
  ParticipantCollaborator,
} from '@org/collaboration/bff';
import { SupabaseClientDataAccess } from '../../supabase-client';
import { toRight } from '../collaboration.mapper';
import { fetchAccountNames } from '../accounts';

/**
 * BFF : les participants d'un objectif principal. Filtré sur le propriétaire de l'arbre : pour
 * toute autre personne, l'objectif est introuvable. Les invitations en attente ne sont lues que
 * pour le propriétaire.
 */
export class SupabaseGetParticipantsQuery implements GetParticipantsQuery {
  constructor(private readonly supabaseClient: SupabaseClientDataAccess) {}

  async execute(input: GetParticipantsInput): Promise<GetParticipantsOutput | null> {
    const db = this.supabaseClient.clientInstance;
    const { objectiveId, ownerId, readerId } = input;

    const objectiveResult = await db
      .from('objectives')
      .select('id')
      .eq('id', objectiveId)
      .eq('user_id', ownerId)
      .is('parent_id', null)
      .maybeSingle();

    if (objectiveResult.error) {
      throw new Error(`Erreur récupération objectif: ${objectiveResult.error.message}`);
    }

    if (!objectiveResult.data) return null;

    const [collaborationsResult, invitationsResult] = await Promise.all([
      db
        .from('objective_collaborations')
        .select('user_id, right')
        .eq('objective_id', objectiveId)
        .order('created_at')
        .order('user_id'),
      readerId === ownerId
        ? db
            .from('objective_invitations')
            .select('id, email, right, created_at')
            .eq('objective_id', objectiveId)
            .order('created_at')
            .order('id')
        : null,
    ]);

    if (collaborationsResult.error) {
      throw new Error(`Erreur récupération collaborateurs: ${collaborationsResult.error.message}`);
    }

    if (invitationsResult?.error) {
      throw new Error(`Erreur récupération invitations: ${invitationsResult.error.message}`);
    }

    const accounts = await fetchAccountNames(this.supabaseClient, [
      ownerId,
      ...collaborationsResult.data.map((row) => row.user_id),
    ]);

    const owner = accounts.get(ownerId);
    if (!owner) return null;

    const collaborators: ParticipantCollaborator[] = [];
    for (const row of collaborationsResult.data) {
      const account = accounts.get(row.user_id);
      if (account) {
        collaborators.push({
          id: row.user_id,
          name: account.name,
          email: account.email,
          right: toRight(row.right),
        });
      }
    }

    return {
      owner: { id: ownerId, name: owner.name, email: owner.email },
      collaborators,
      pendingInvitations: (invitationsResult?.data ?? []).map((row) => ({
        id: row.id,
        email: row.email,
        right: toRight(row.right),
        createdAt: new Date(row.created_at),
      })),
    };
  }
}

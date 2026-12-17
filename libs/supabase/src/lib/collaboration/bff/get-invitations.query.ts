import { normalizeEmail } from '@org/collaboration';
import {
  GetInvitationsInput,
  GetInvitationsOutput,
  GetInvitationsQuery,
  ReceivedInvitation,
} from '@org/collaboration/bff';
import { SupabaseClientDataAccess } from '../../supabase-client';
import { toRight } from '../collaboration.mapper';
import { fetchAccountNames } from '../accounts';

/**
 * BFF : les invitations faites à l'adresse du compte d'une personne. L'adresse est celle de la
 * personne connectée, jamais reçue du client, et c'est sur elle que la lecture filtre.
 */
export class SupabaseGetInvitationsQuery implements GetInvitationsQuery {
  constructor(private readonly supabaseClient: SupabaseClientDataAccess) {}

  async execute(input: GetInvitationsInput): Promise<GetInvitationsOutput> {
    const { data, error } = await this.supabaseClient.clientInstance
      .from('objective_invitations')
      .select('id, right, created_at, objectives!inner(title, user_id)')
      .eq('email', normalizeEmail(input.inviteeEmail))
      .order('created_at')
      .order('id');

    if (error) {
      throw new Error(`Erreur récupération invitations: ${error.message}`);
    }

    // `objectives` est l'objectif de l'invitation : un seul, puisque sa clé étrangère y mène.
    const owners = await fetchAccountNames(
      this.supabaseClient,
      data.map((row) => row.objectives.user_id),
    );

    const invitations: ReceivedInvitation[] = [];
    for (const row of data) {
      const owner = owners.get(row.objectives.user_id);
      if (owner) {
        invitations.push({
          id: row.id,
          objectiveTitle: row.objectives.title,
          right: toRight(row.right),
          invitedBy: { name: owner.name, email: owner.email },
          createdAt: new Date(row.created_at),
        });
      }
    }

    return { invitations };
  }
}

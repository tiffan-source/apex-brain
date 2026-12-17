import { normalizeEmail } from '@org/collaboration';
import {
  GetInvitationsInput,
  GetInvitationsOutput,
  GetInvitationsQuery,
  ReceivedInvitation,
} from '@org/collaboration/bff';
import { SupabaseClientDataAccess } from '../../supabase-client';
import { toRight } from '../collaboration.mapper';
import { fetchPeople } from '../people';

/**
 * BFF : les invitations faites à l'adresse confirmée d'une personne. L'adresse est lue dans son
 * compte, jamais reçue du client, et c'est sur elle que la lecture filtre : sans adresse confirmée,
 * aucune invitation.
 */
export class SupabaseGetInvitationsQuery implements GetInvitationsQuery {
  constructor(private readonly supabaseClient: SupabaseClientDataAccess) {}

  async execute(input: GetInvitationsInput): Promise<GetInvitationsOutput> {
    const invitee = (await fetchPeople(this.supabaseClient, [input.inviteeId])).get(input.inviteeId);
    if (!invitee?.emailConfirmed) return { invitations: [] };

    const { data, error } = await this.supabaseClient.clientInstance
      .from('objective_invitations')
      .select('id, right, created_at, objectives!inner(title, user_id)')
      .eq('email', normalizeEmail(invitee.email))
      .order('created_at')
      .order('id');

    if (error) {
      throw new Error(`Erreur récupération invitations: ${error.message}`);
    }

    // `objectives` est l'objectif de l'invitation : un seul, puisque sa clé étrangère y mène.
    const owners = await fetchPeople(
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

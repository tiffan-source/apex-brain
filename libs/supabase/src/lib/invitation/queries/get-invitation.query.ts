import { GetInvitationQuery, GetInvitationQueryInput, Invitation, InvitationRight } from '@org/invitation';
import { SupabaseClientDataAccess } from '../../supabase-client';

export class SupabaseGetInvitationQuery implements GetInvitationQuery {
  constructor(private readonly supabaseClient: SupabaseClientDataAccess) {}

  async execute({ invitationId }: GetInvitationQueryInput): Promise<Invitation | null> {
    const { data, error } = await this.supabaseClient.clientInstance
      .from('invitations')
      .select('id, recipient_email, resource_type, resource_id, access_right')
      .eq('id', invitationId)
      .maybeSingle();

    if (error) throw new Error(`Erreur lecture invitation: ${error.message}`);
    if (!data) return null;

    return new Invitation(
      data.id,
      data.recipient_email,
      { type: data.resource_type, id: data.resource_id },
      // La contrainte `invitations_right_known` n'admet que les droits du domaine.
      data.access_right as InvitationRight,
    );
  }
}

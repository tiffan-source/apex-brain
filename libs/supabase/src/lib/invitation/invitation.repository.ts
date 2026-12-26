import { AlreadyInvitedError, Invitation, InvitationRepository } from '@org/invitation';
import { SupabaseClientDataAccess } from '../supabase-client';

/** La contrainte qui n'admet qu'une invitation par destinataire et par ressource. */
const ONE_PER_RECIPIENT = 'invitations_one_per_recipient';

export class SupabaseInvitationRepository implements InvitationRepository {
  constructor(private readonly supabaseClient: SupabaseClientDataAccess) {}

  async insert({ id, recipient, resource, right }: Invitation): Promise<void> {
    const { error } = await this.supabaseClient.clientInstance.from('invitations').insert({
      id,
      recipient_email: recipient,
      resource_type: resource.type,
      resource_id: resource.id,
      access_right: right,
    });

    if (error?.code === '23505' && error.message.includes(ONE_PER_RECIPIENT)) {
      throw new AlreadyInvitedError(resource);
    }
    if (error) throw new Error(`Erreur insertion invitation: ${error.message}`);
  }
}

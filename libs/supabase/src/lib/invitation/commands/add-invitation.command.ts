import { AddInvitationCommand, AddInvitationCommandOutput, Invitation } from '@org/invitation';
import { SupabaseClientDataAccess } from '../../supabase-client';

/** La contrainte qui n'admet qu'une invitation par destinataire et par ressource. */
const ONE_PER_RECIPIENT = 'invitations_one_per_recipient';

/** Le trigger qui refuse une invitation sur un objectif qui n'existe pas, ou plus. */
const OBJECTIVE_EXISTS = 'invitations_objective_exists';

export class SupabaseAddInvitationCommand implements AddInvitationCommand {
  constructor(private readonly supabaseClient: SupabaseClientDataAccess) {}

  async execute({ id, recipient, resource, right }: Invitation): Promise<AddInvitationCommandOutput> {
    const { error } = await this.supabaseClient.clientInstance.from('invitations').insert({
      id,
      recipient_email: recipient,
      resource_type: resource.type,
      resource_id: resource.id,
      access_right: right,
    });

    if (error?.code === '23505' && error.message.includes(ONE_PER_RECIPIENT)) {
      return { added: false, reason: 'alreadyInvited' };
    }
    if (error?.code === '23503' && error.message.includes(OBJECTIVE_EXISTS)) {
      return { added: false, reason: 'resourceNotFound' };
    }
    if (error) throw new Error(`Erreur insertion invitation: ${error.message}`);

    return { added: true };
  }
}

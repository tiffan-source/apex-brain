import { RemoveInvitationCommand, RemoveInvitationCommandInput } from '@org/invitation';
import { SupabaseClientDataAccess } from '../../supabase-client';

export class SupabaseRemoveInvitationCommand implements RemoveInvitationCommand {
  constructor(private readonly supabaseClient: SupabaseClientDataAccess) {}

  async execute({ invitationId }: RemoveInvitationCommandInput): Promise<void> {
    const { error } = await this.supabaseClient.clientInstance
      .from('invitations')
      .delete()
      .eq('id', invitationId);

    if (error) throw new Error(`Erreur suppression invitation: ${error.message}`);
  }
}

import { GetUserByEmailQuery, GetUserByEmailQueryInput, GetUserByEmailQueryOutput } from '@org/user';
import { SupabaseClientDataAccess } from '../../supabase-client';

export class SupabaseGetUserByEmailQuery implements GetUserByEmailQuery {
  constructor(private readonly supabaseClient: SupabaseClientDataAccess) {}

  /** Par une fonction SQL : l'API d'administration de Supabase ne cherche pas un compte par son adresse. */
  async execute({ email }: GetUserByEmailQueryInput): Promise<GetUserByEmailQueryOutput | null> {
    const { data, error } = await this.supabaseClient.clientInstance.rpc('get_user_id_by_email', {
      p_email: email,
    });

    if (error) throw new Error(`Erreur recherche d'un compte par adresse: ${error.message}`);

    return data ? { id: data } : null;
  }
}

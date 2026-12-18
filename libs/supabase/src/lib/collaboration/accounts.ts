import { AccountLookup } from '@org/collaboration-invitation';
import { displayNameOf } from '../auth/display-name';
import { SupabaseClientDataAccess } from '../supabase-client';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Un id de compte est un UUID : autre chose ne désigne personne, et la base refuserait de le lire. */
export function isAccountId(value: string): boolean {
  return UUID.test(value);
}

/**
 * Le nom affiché et l'adresse de ces comptes, par id, en une seule lecture : ce que les lectures BFF
 * de la collaboration montrent d'un propriétaire ou d'un collaborateur. Le nom vaut l'adresse quand
 * la personne n'en a pas donné. Les comptes vivent dans le schéma `auth`, que l'API de données
 * n'expose pas : la fonction `get_accounts`, réservée au serveur, les lit.
 */
export async function fetchAccountNames(
  access: SupabaseClientDataAccess,
  accountIds: readonly string[],
): Promise<Map<string, { name: string; email: string }>> {
  const ids = [...new Set(accountIds)].filter(isAccountId);
  if (ids.length === 0) return new Map();

  const { data, error } = await access.clientInstance.rpc('get_accounts', { p_ids: ids });

  if (error) {
    throw new Error(`Erreur récupération des comptes: ${error.message}`);
  }

  return new Map(
    (data ?? []).map((row) => {
      const email = row.email ?? '';
      const metadata = row.user_metadata;
      const name = displayNameOf(
        typeof metadata === 'object' && metadata !== null && !Array.isArray(metadata)
          ? (metadata as Record<string, unknown>)
          : undefined,
      );
      return [row.id, { name: name ?? email, email }];
    }),
  );
}

/** Le compte d'une adresse, lu dans Supabase Auth : le port du workflow d'invitation. */
export class SupabaseAccountLookup implements AccountLookup {
  constructor(private readonly supabaseClient: SupabaseClientDataAccess) {}

  async findIdByEmail(email: string): Promise<string | null> {
    // L'API d'administration de Supabase ne retrouve pas un compte par son adresse : une fonction
    // SQL réservée au serveur le fait, sans la casse.
    const { data, error } = await this.supabaseClient.clientInstance.rpc('find_account_id_by_email', {
      p_email: email,
    });

    if (error) {
      throw new Error(`Erreur recherche du compte d'une adresse: ${error.message}`);
    }

    return data ?? null;
  }
}

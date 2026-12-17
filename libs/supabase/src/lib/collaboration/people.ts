import { Person, PeopleDirectory } from '@org/collaboration';
import { displayNameOf } from '../auth/display-name';
import { Database } from '../database.types';
import { SupabaseClientDataAccess } from '../supabase-client';

type AccountRow = Database['public']['Functions']['get_accounts']['Returns'][number];

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Un id de personne est un UUID : autre chose ne désigne personne, et la base refuserait de le lire. */
export function isPersonId(value: string): boolean {
  return UUID.test(value);
}

/** Une personne telle que la collaboration la montre : son nom vaut son adresse quand elle n'en a pas donné. */
export function toPerson(row: AccountRow): Person {
  const email = row.email ?? '';
  const metadata = row.user_metadata;

  return {
    id: row.id,
    name:
      displayNameOf(
        typeof metadata === 'object' && metadata !== null && !Array.isArray(metadata)
          ? (metadata as Record<string, unknown>)
          : undefined,
      ) ?? email,
    email,
    emailConfirmed: row.email_confirmed,
  };
}

/**
 * Les comptes de ces personnes, par id, en une seule lecture. Les comptes vivent dans le schéma
 * `auth`, que l'API de données n'expose pas : la fonction `get_accounts`, réservée au serveur, n'en
 * rend que l'adresse, sa confirmation et le nom.
 */
export async function fetchPeople(
  access: SupabaseClientDataAccess,
  personIds: readonly string[],
): Promise<Map<string, Person>> {
  const ids = [...new Set(personIds)].filter(isPersonId);
  if (ids.length === 0) return new Map();

  const { data, error } = await access.clientInstance.rpc('get_accounts', { p_ids: ids });

  if (error) {
    throw new Error(`Erreur récupération des comptes: ${error.message}`);
  }

  return new Map((data ?? []).map((row) => [row.id, toPerson(row)]));
}

/** L'annuaire des personnes, lu dans les comptes de Supabase Auth. */
export class SupabasePeopleDirectory implements PeopleDirectory {
  constructor(private readonly supabaseClient: SupabaseClientDataAccess) {}

  async findById(personId: string): Promise<Person | null> {
    return (await fetchPeople(this.supabaseClient, [personId])).get(personId) ?? null;
  }

  async findConfirmedByEmail(email: string): Promise<Person | null> {
    // L'API d'administration de Supabase ne retrouve pas un compte par son adresse : une fonction
    // SQL réservée au serveur le fait, sans la casse, et ne rend que les comptes confirmés.
    const { data, error } = await this.supabaseClient.clientInstance.rpc('find_confirmed_account_by_email', {
      p_email: email,
    });

    if (error) {
      throw new Error(`Erreur recherche du compte d'une adresse: ${error.message}`);
    }

    const row = data?.[0];
    return row ? toPerson(row) : null;
  }
}

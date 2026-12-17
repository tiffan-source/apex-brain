import { FailToSaveObjectiveError, ObjectiveNotFoundError } from '@org/objective';
import { SupabaseClientDataAccess } from '../../supabase-client';

type PostgresError = { code?: string; message: string };

/**
 * Refuser d'insérer sous un porteur qui n'est pas celui de cette personne : la clé étrangère
 * vérifie qu'il existe, pas à qui il est. Une ligne ne changeant jamais de propriétaire, seul son
 * effacement peut survenir ensuite, et la clé étrangère le voit (`insertError`).
 */
export async function requireOwnedHolder(
  access: SupabaseClientDataAccess,
  holderId: string,
  ownerId: string,
): Promise<void> {
  const { data, error } = await access.clientInstance
    .from('objectives')
    .select('id')
    .eq('id', holderId)
    .eq('user_id', ownerId)
    .maybeSingle();

  if (error) {
    console.error('Erreur vérification du porteur:', error);
    throw new FailToSaveObjectiveError(holderId);
  }

  if (!data) {
    throw new ObjectiveNotFoundError(holderId);
  }
}

/** L'erreur du domaine pour une insertion refusée par la base. */
export function insertError(
  error: PostgresError,
  holderConstraint: string,
  holderId: string,
): ObjectiveNotFoundError | FailToSaveObjectiveError {
  if (error.code === '23503' && error.message.includes(holderConstraint)) {
    return new ObjectiveNotFoundError(holderId);
  }

  console.error("Erreur lors de l'insertion:", error);
  return new FailToSaveObjectiveError(holderId);
}

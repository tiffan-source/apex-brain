import { Collaboration, COLLABORATION_RIGHTS, CollaborationRight, Invitation } from '@org/collaboration';
import { Database } from '../database.types';

export type InvitationRow = Database['public']['Tables']['objective_invitations']['Row'];
export type CollaborationRow = Database['public']['Tables']['objective_collaborations']['Row'];

/** Le droit lu en base, que sa contrainte tient à `read` ou `write`. */
export function toRight(value: string): CollaborationRight {
  const right = COLLABORATION_RIGHTS.find((candidate) => candidate === value);
  if (!right) {
    throw new Error(`Droit de collaboration inattendu: ${value}`);
  }
  return right;
}

export function toInvitation(row: InvitationRow): Invitation {
  return new Invitation(row.id, row.objective_id, row.email, toRight(row.right), new Date(row.created_at));
}

export function toCollaboration(row: CollaborationRow): Collaboration {
  return new Collaboration(row.objective_id, row.user_id, toRight(row.right), new Date(row.created_at));
}

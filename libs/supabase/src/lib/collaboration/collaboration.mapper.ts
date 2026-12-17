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
  return {
    id: row.id,
    objectiveId: row.objective_id,
    email: row.email,
    right: toRight(row.right),
    createdAt: new Date(row.created_at),
  };
}

export function toCollaboration(row: CollaborationRow): Collaboration {
  return {
    objectiveId: row.objective_id,
    collaboratorId: row.user_id,
    right: toRight(row.right),
    createdAt: new Date(row.created_at),
  };
}

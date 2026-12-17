import { Invitation } from '../models/invitation';
import { CollaborationRight } from '../models/right';

/** Ce que rend l'invitation d'une adresse : l'invitation enregistrée, telle que le propriétaire la voit. */
export type InvitationOutput = {
  id: string;
  objectiveId: string;
  /** En minuscules et sans espaces autour. */
  email: string;
  right: CollaborationRight;
  createdAt: Date;
};

export function toInvitationOutput(invitation: Invitation): InvitationOutput {
  return {
    id: invitation.id,
    objectiveId: invitation.objectiveId,
    email: invitation.email,
    right: invitation.right,
    createdAt: invitation.createdAt,
  };
}

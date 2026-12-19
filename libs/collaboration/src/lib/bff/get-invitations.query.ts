/**
 * BFF — lecture destinée aux clients d'Apex (web et mobile), pas au domaine : aucun geste ne s'en
 * sert (règle de lint). Le module Supabase l'implémente directement
 * (docs/adr/0006-commandes-et-bff.md).
 */
import { CollaborationRight } from '../models/right';

export type GetInvitationsInput = {
  /** L'adresse du compte de la personne connectée, jamais reçue du client. */
  inviteeEmail: string;
};

/** Ce qu'un invité voit avant d'accepter : qui l'invite, le titre de l'objectif, le droit proposé. */
export type ReceivedInvitation = {
  id: string;
  objectiveTitle: string;
  right: CollaborationRight;
  invitedBy: { name: string; email: string };
  createdAt: Date;
};

export type GetInvitationsOutput = {
  /** Triées par date d'invitation, pour un affichage stable. */
  invitations: ReceivedInvitation[];
};

/** Les invitations faites à l'adresse du compte d'une personne. */
export abstract class GetInvitationsQuery {
  abstract execute(input: GetInvitationsInput): Promise<GetInvitationsOutput>;
}

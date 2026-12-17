/**
 * BFF — lecture destinée aux clients d'Apex (web et mobile), pas au domaine : aucun geste ne s'en
 * sert (règle de lint). Le module Supabase l'implémente directement
 * (docs/adr/0006-commandes-et-bff.md).
 */
import { CollaborationRight } from '../models/right';

export type GetInvitationsInput = {
  /** La personne qui lit : son adresse confirmée est lue dans l'annuaire, jamais reçue du client. */
  inviteeId: string;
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

/**
 * Les invitations faites à l'adresse confirmée d'une personne. Aucune si elle n'a pas confirmé son
 * adresse.
 */
export abstract class GetInvitationsQuery {
  abstract execute(input: GetInvitationsInput): Promise<GetInvitationsOutput>;
}

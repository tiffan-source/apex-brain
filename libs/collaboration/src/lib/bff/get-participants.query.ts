/**
 * BFF — lecture destinée aux clients d'Apex (web et mobile), pas au domaine : aucun geste ne s'en
 * sert (règle de lint). Le module Supabase l'implémente directement
 * (docs/adr/0006-commandes-et-bff.md).
 */
import { CollaborationRight } from '../models/right';

export type GetParticipantsInput = {
  /** L'objectif principal partagé. */
  objectiveId: string;
  /** Le propriétaire de l'arbre : pour toute autre personne, l'objectif est introuvable. */
  ownerId: string;
  /** La personne qui lit : les invitations en attente ne regardent que le propriétaire. */
  readerId: string;
};

export type ParticipantOwner = { id: string; name: string; email: string };

export type ParticipantCollaborator = { id: string; name: string; email: string; right: CollaborationRight };

export type PendingInvitation = { id: string; email: string; right: CollaborationRight; createdAt: Date };

export type GetParticipantsOutput = {
  owner: ParticipantOwner;
  /** Triés par date d'acceptation, pour un affichage stable. */
  collaborators: ParticipantCollaborator[];
  /** Vide pour un collaborateur. Triées par date d'invitation. */
  pendingInvitations: PendingInvitation[];
};

/**
 * Les participants d'un objectif principal : son propriétaire, ses collaborateurs et, pour le
 * propriétaire seulement, ses invitations en attente. `null` si l'objectif n'existe pas, n'est pas
 * principal, ou n'est pas à ce propriétaire.
 */
export abstract class GetParticipantsQuery {
  abstract execute(input: GetParticipantsInput): Promise<GetParticipantsOutput | null>;
}

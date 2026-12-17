import {
  AlreadyInvitedError,
  Collaboration,
  CollaborationRepository,
  CollaborationRight,
  Invitation,
  Invitee,
  NewInvitation,
  ObjectiveNotFoundError,
} from '@org/collaboration';
import { SupabaseClientDataAccess } from '../supabase-client';
import { toCollaboration, toInvitation } from './collaboration.mapper';
import { isAccountId } from './accounts';

/**
 * Les invitations et les collaborations, dans Supabase.
 *
 * Le serveur contourne la RLS : chaque chemin filtre donc lui-même sur une personne
 * (docs/adr/0002-acces-aux-donnees.md). L'invité par l'adresse de l'invitation, le collaborateur par
 * son id, tous deux dans l'instruction elle-même. Le propriétaire n'est pas une colonne de ces
 * tables : une écriture qui lui est réservée vérifie d'abord que l'objectif est le sien (`owns`).
 * Un objectif ne changeant jamais de propriétaire, seul son effacement peut survenir ensuite, et la
 * cascade ou la clé étrangère le voient.
 */
export class SupabaseCollaborationRepository implements CollaborationRepository {
  constructor(private readonly supabaseClient: SupabaseClientDataAccess) {}

  private get db() {
    return this.supabaseClient.clientInstance;
  }

  async insertInvitation(invitation: NewInvitation, ownerId: string): Promise<Invitation> {
    const { objectiveId } = invitation;
    if (!(await this.owns(objectiveId, ownerId))) {
      throw new ObjectiveNotFoundError(objectiveId);
    }

    const { data, error } = await this.db
      .from('objective_invitations')
      .insert({
        id: invitation.id,
        objective_id: objectiveId,
        email: invitation.email,
        right: invitation.right,
      })
      .select()
      .single();

    if (error) {
      // Une seule invitation par objectif et par adresse : une autre vient d'être enregistrée.
      if (error.code === '23505' && error.message.includes('objective_invitations_objective_id_email_key')) {
        throw new AlreadyInvitedError(objectiveId);
      }
      // L'objectif a été effacé depuis la vérification.
      if (error.code === '23503' && error.message.includes('objective_invitations_objective_id_fkey')) {
        throw new ObjectiveNotFoundError(objectiveId);
      }
      throw new Error(`Erreur enregistrement de l'invitation: ${error.message}`);
    }

    return toInvitation(data);
  }

  async findInvitationByEmail(
    objectiveId: string,
    email: string,
    ownerId: string,
  ): Promise<Invitation | null> {
    // L'invitation est à qui appartient son objectif (jointure interne).
    const { data, error } = await this.db
      .from('objective_invitations')
      .select('id, objective_id, email, right, created_at, objectives!inner(user_id)')
      .eq('objective_id', objectiveId)
      .eq('email', email)
      .eq('objectives.user_id', ownerId)
      .maybeSingle();

    if (error) {
      throw new Error(`Erreur récupération de l'invitation: ${error.message}`);
    }

    return data ? toInvitation(data) : null;
  }

  async deleteInvitation(invitationId: string, objectiveId: string, ownerId: string): Promise<boolean> {
    if (!(await this.owns(objectiveId, ownerId))) return false;

    const { data, error } = await this.db
      .from('objective_invitations')
      .delete()
      .eq('id', invitationId)
      .eq('objective_id', objectiveId)
      .select('id');

    if (error) {
      throw new Error(`Erreur suppression de l'invitation: ${error.message}`);
    }

    return (data?.length ?? 0) === 1;
  }

  async updateRight(
    objectiveId: string,
    collaboratorId: string,
    right: CollaborationRight,
    ownerId: string,
  ): Promise<Collaboration | null> {
    if (!isAccountId(collaboratorId) || !(await this.owns(objectiveId, ownerId))) return null;

    const { data, error } = await this.db
      .from('objective_collaborations')
      .update({ right })
      .eq('objective_id', objectiveId)
      .eq('user_id', collaboratorId)
      .select()
      .maybeSingle();

    if (error) {
      throw new Error(`Erreur modification du droit: ${error.message}`);
    }

    return data ? toCollaboration(data) : null;
  }

  async deleteCollaboration(objectiveId: string, collaboratorId: string, ownerId: string): Promise<boolean> {
    if (!isAccountId(collaboratorId) || !(await this.owns(objectiveId, ownerId))) return false;

    return this.deleteCollaborationRow(objectiveId, collaboratorId);
  }

  async acceptInvitation(invitationId: string, invitee: Invitee): Promise<Collaboration | null> {
    // Une seule instruction dans la base : l'invitation faite à cette adresse disparaît et la
    // collaboration naît, ou rien ne se passe.
    const { data, error } = await this.db.rpc('accept_objective_invitation', {
      p_invitation_id: invitationId,
      p_user_id: invitee.id,
      p_email: invitee.email,
    });

    if (error) {
      throw new Error(`Erreur acceptation de l'invitation: ${error.message}`);
    }

    const row = data?.[0];
    return row ? toCollaboration(row) : null;
  }

  async deleteInvitationSentTo(invitationId: string, email: string): Promise<boolean> {
    const { data, error } = await this.db
      .from('objective_invitations')
      .delete()
      .eq('id', invitationId)
      .eq('email', email)
      .select('id');

    if (error) {
      throw new Error(`Erreur refus de l'invitation: ${error.message}`);
    }

    return (data?.length ?? 0) === 1;
  }

  async findCollaboration(objectiveId: string, collaboratorId: string): Promise<Collaboration | null> {
    if (!isAccountId(collaboratorId)) return null;

    const { data, error } = await this.db
      .from('objective_collaborations')
      .select()
      .eq('objective_id', objectiveId)
      .eq('user_id', collaboratorId)
      .maybeSingle();

    if (error) {
      throw new Error(`Erreur récupération de la collaboration: ${error.message}`);
    }

    return data ? toCollaboration(data) : null;
  }

  async deleteOwnCollaboration(objectiveId: string, collaboratorId: string): Promise<boolean> {
    if (!isAccountId(collaboratorId)) return false;

    return this.deleteCollaborationRow(objectiveId, collaboratorId);
  }

  private async deleteCollaborationRow(objectiveId: string, collaboratorId: string): Promise<boolean> {
    const { data, error } = await this.db
      .from('objective_collaborations')
      .delete()
      .eq('objective_id', objectiveId)
      .eq('user_id', collaboratorId)
      .select('user_id');

    if (error) {
      throw new Error(`Erreur suppression de la collaboration: ${error.message}`);
    }

    return (data?.length ?? 0) === 1;
  }

  /** L'objectif est-il à cette personne ? Le filtre des écritures réservées au propriétaire. */
  private async owns(objectiveId: string, ownerId: string): Promise<boolean> {
    const { data, error } = await this.db
      .from('objectives')
      .select('id')
      .eq('id', objectiveId)
      .eq('user_id', ownerId)
      .maybeSingle();

    if (error) {
      throw new Error(`Erreur vérification du propriétaire: ${error.message}`);
    }

    return data !== null;
  }
}

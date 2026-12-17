import { InvitationNotFoundError } from '../errors/invitation-not-found.error';
import { normalizeEmail } from '../models/email-address';
import { Invitee } from '../protocols/collaboration.repository';
import { PeopleDirectory } from '../protocols/people-directory';

/**
 * La personne qui répond à une invitation, avec son adresse confirmée lue dans l'annuaire : elle
 * ne vient jamais du corps de la requête. Sans adresse confirmée, aucune invitation n'est la sienne :
 * celle qu'elle vise est introuvable.
 */
export async function requireInvitee(
  people: PeopleDirectory,
  inviteeId: string,
  invitationId: string,
): Promise<Invitee> {
  const person = await people.findById(inviteeId);
  if (!person?.emailConfirmed) {
    throw new InvitationNotFoundError(invitationId);
  }
  return { id: person.id, email: normalizeEmail(person.email) };
}

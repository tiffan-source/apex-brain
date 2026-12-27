export type RemoveInvitationCommandInput = { invitationId: string };

/**
 * Effacer une invitation, qui n'attend plus de réponse. Effacer celle qui n'existe plus ne change rien ; une
 * panne lève une erreur.
 */
export abstract class RemoveInvitationCommand {
  abstract execute(input: RemoveInvitationCommandInput): Promise<void>;
}

import { normalizeEmail } from '@org/collaboration';
import { InMemoryEmailSender } from '../memory/in-memory-email-sender';
import { InMemoryInvitationEmailComposer } from '../memory/in-memory-invitation-email-composer';
import { AccountLookup } from '../workflow/actors.protocols';

/**
 * Les comptes, tels que le fournisseur d'identité les tient : dans l'application de test, ceux de sa
 * doublure, que cette bibliothèque n'importe pas.
 */
export type InvitationAccountsTable = ReadonlyMap<string, { id: string; email: string }>;

/** Comme l'adaptateur Supabase : une adresse retrouve son compte sans la casse ni les espaces autour. */
export class InMemoryAccountLookup extends AccountLookup {
  constructor(private readonly accounts: InvitationAccountsTable) {
    super();
  }

  async findIdByEmail(email: string): Promise<string | null> {
    const wanted = normalizeEmail(email);
    for (const account of this.accounts.values()) {
      if (normalizeEmail(account.email) === wanted) return account.id;
    }
    return null;
  }
}

/**
 * Les doublures des trois ports que le workflow d'invitation déclare lui-même : le compte d'une adresse
 * (lu dans les comptes qu'on lui donne), une rédaction fixe et une boîte d'envoi en mémoire. L'objectif
 * et la collaboration ont les leurs (`@org/objective/testing`, `@org/collaboration/testing`).
 */
export function createInMemoryInvitationInfrastructure(sources: { accounts: InvitationAccountsTable }) {
  return {
    accountLookup: new InMemoryAccountLookup(sources.accounts),
    emailComposer: new InMemoryInvitationEmailComposer(),
    emailSender: new InMemoryEmailSender(),
  };
}

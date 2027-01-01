import {
  GetUserByEmailQuery,
  GetUserByEmailQueryInput,
  GetUserByEmailQueryOutput,
} from '../queries/get-user-by-email.query';

/** Les comptes que le test donne, relus à chaque demande ; confirmés, sauf mention contraire. */
export class InMemoryGetUserByEmailQuery extends GetUserByEmailQuery {
  constructor(private readonly accounts: () => Iterable<{ id: string; email: string; confirmed?: boolean }>) {
    super();
  }

  async execute({ email }: GetUserByEmailQueryInput): Promise<GetUserByEmailQueryOutput | null> {
    const wanted = email.trim().toLowerCase();
    const account = [...this.accounts()].find(
      ({ email, confirmed = true }) => confirmed && email.toLowerCase() === wanted,
    );
    return account ? { id: account.id } : null;
  }
}

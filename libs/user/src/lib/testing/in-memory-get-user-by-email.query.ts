import {
  GetUserByEmailQuery,
  GetUserByEmailQueryInput,
  GetUserByEmailQueryOutput,
} from '../queries/get-user-by-email.query';

/** Les comptes que le test donne, relus à chaque demande. */
export class InMemoryGetUserByEmailQuery extends GetUserByEmailQuery {
  constructor(private readonly accounts: () => Iterable<{ id: string; email: string }>) {
    super();
  }

  async execute({ email }: GetUserByEmailQueryInput): Promise<GetUserByEmailQueryOutput | null> {
    const wanted = email.trim().toLowerCase();
    const account = [...this.accounts()].find((candidate) => candidate.email.toLowerCase() === wanted);
    return account ? { id: account.id } : null;
  }
}

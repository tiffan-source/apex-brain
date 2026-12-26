import { GetUserByEmailQuery } from '@org/user';
import { IUserActor } from '../workflow/actors.protocols';

/** L'acteur personne du workflow, branché sur `@org/user`. */
export class UserService implements IUserActor {
  constructor(private readonly getUserByEmail: GetUserByEmailQuery) {}

  async findUserIdByEmail(email: string): Promise<string | null> {
    return (await this.getUserByEmail.execute({ email }))?.id ?? null;
  }
}

import type { CanActivate, ExecutionContext } from '@nestjs/common';
import { Inject, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { Authorization } from '@org/authorization';
import type { AuthenticatedRequest } from '../auth/authenticated-request';
import { resourceNotFound, unauthenticated } from '../http/api-error';

/**
 * Ce qu'une route exige. Le serveur en décide seul : de la requête, la garde ne lit que l'id de la ressource,
 * dans l'URL, et la personne, dans son jeton.
 */
export type AccessRequirement = {
  /** Le type de la ressource, dans le modèle OpenFGA. */
  resource: string;
  /** Une permission, jamais une relation enregistrée comme `owner` : le modèle seul dit qui a la permission. */
  relation: `can_${string}`;
  /** Le paramètre de l'URL qui porte l'id de la ressource. */
  idParam: string;
};

/** Réserver une route (ou celles d'un contrôleur) à qui a cette permission sur la ressource de l'URL. */
export const RequiresAccess = Reflector.createDecorator<AccessRequirement>();

/**
 * Garde globale, après `AuthGuard` dont elle lit `request.user` : une route marquée `@RequiresAccess(…)` ne
 * s'ouvre que si le système d'autorisation dit oui. Sinon, la ressource est introuvable (`404`), qu'elle existe
 * ou non. Une panne remonte en 500 : l'accès ne s'ouvre jamais sans réponse.
 */
@Injectable()
export class AuthorizationGuard implements CanActivate {
  constructor(
    @Inject(Reflector) private readonly reflector: Reflector,
    @Inject(Authorization) private readonly authorization: Authorization,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const requirement = this.reflector.getAllAndOverride(RequiresAccess, [
      context.getHandler(),
      context.getClass(),
    ]);

    if (!requirement) {
      return true;
    }

    const { user, params } = context.switchToHttp().getRequest<AuthenticatedRequest>();
    if (!user) throw unauthenticated();

    const { relation, idParam } = requirement;
    const resource = { type: requirement.resource, id: params[idParam] as string };

    if (!(await this.authorization.check({ userId: user.id, relation, resource }))) {
      throw resourceNotFound(resource);
    }

    return true;
  }
}

import type { CanActivate, ExecutionContext } from '@nestjs/common';
import { Inject, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { ObjectivePermission } from '@org/authorization';
import { ObjectiveAccess } from '@org/authorization';
import { ObjectiveNotFoundError } from '@org/objective';
import type { AuthenticatedRequest } from '../auth/authenticated-request';
import { DomainFailureException, unauthenticated } from '../http/api-error';

/** La permission qu'une route (ou celles d'un contrôleur) demande sur l'objectif de son URL, `:objectiveId`. */
export const RequiresAccess = Reflector.createDecorator<ObjectivePermission>();

/**
 * Garde globale, après `AuthGuard` dont elle lit `request.user` : sur une route marquée
 * `@RequiresAccess(…)`, la personne doit avoir cette permission sur l'objectif. Sinon,
 * `404 OBJECTIVE_NOT_FOUND`, comme pour un objectif qui n'existe pas : on ne révèle pas qu'il existe.
 * Une panne du système d'autorisation remonte en 500 : l'accès ne s'ouvre jamais sans réponse.
 */
@Injectable()
export class ObjectiveAccessGuard implements CanActivate {
  constructor(
    @Inject(Reflector) private readonly reflector: Reflector,
    @Inject(ObjectiveAccess) private readonly objectiveAccess: ObjectiveAccess,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const permission = this.reflector.getAllAndOverride(RequiresAccess, [
      context.getHandler(),
      context.getClass(),
    ]);

    if (!permission) {
      return true;
    }

    const { user, params } = context.switchToHttp().getRequest<AuthenticatedRequest>();
    if (!user) throw unauthenticated();

    const objectiveId = params['objectiveId'] as string;

    if (!(await this.objectiveAccess.allows(user.id, permission, objectiveId))) {
      throw new DomainFailureException(new ObjectiveNotFoundError(objectiveId));
    }

    return true;
  }
}

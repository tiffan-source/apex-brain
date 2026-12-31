import type { CanActivate, ExecutionContext } from '@nestjs/common';
import { Inject, Injectable } from '@nestjs/common';
import { ModuleRef, Reflector } from '@nestjs/core';
import type { Resource } from '@org/authorization';
import { Authorization } from '@org/authorization';
import type { AuthenticatedRequest } from '../auth/authenticated-request';
import { insufficientRight, resourceNotFound, unauthenticated } from '../http/api-error';

/**
 * Ce qu'une route exige. Le serveur en décide seul : de la requête, la garde ne lit que l'id de la ressource,
 * dans l'URL, et la personne, dans son jeton.
 */
export type AccessRequirement = {
  /** Le type de la ressource, dans le modèle OpenFGA. */
  resource: string;
  /** Une permission, jamais une relation enregistrée comme `owner` : le modèle seul dit qui a la permission. */
  relation: `can_${string}`;
  /** Le paramètre de l'URL qui porte l'id de la ressource, ou celui de l'élément qu'elle contient (`carriedFor`). */
  idParam: string;
  /**
   * Quand l'URL désigne un élément qui n'a pas de droit à lui, comme un pas : la ressource qui porte son droit,
   * retrouvée par `locator`. Un refus répond alors `404` sous le code de l'élément, celui que la personne a nommé.
   */
  carriedFor?: { element: string; locator: ResourceLocator };
  /**
   * Une personne refusée qui a cette autre permission sait que la ressource existe : elle reçoit ce `code` (`403`)
   * au lieu du `404`.
   */
  refusal?: { ifAlso: `can_${string}`; code: string };
};

/** Le port (son jeton d'injection) qui rend l'id de la ressource portant un élément, ou `null` s'il n'existe pas. */
type ResourceLocator = abstract new (...args: never[]) => {
  execute(element: Resource): Promise<string | null>;
};

/** Réserver une route (ou celles d'un contrôleur) à qui a cette permission sur la ressource de l'URL. */
export const RequiresAccess = Reflector.createDecorator<AccessRequirement>();

/**
 * Garde globale, après `AuthGuard` dont elle lit `request.user` : une route marquée `@RequiresAccess(…)` ne
 * s'ouvre que si le système d'autorisation dit oui. Sinon, la ressource est introuvable (`404`), qu'elle existe
 * ou non, sauf pour qui la voit déjà quand la route le prévoit (`refusal`). Une panne remonte en 500 : l'accès ne s'ouvre jamais sans réponse.
 */
@Injectable()
export class AuthorizationGuard implements CanActivate {
  constructor(
    @Inject(Reflector) private readonly reflector: Reflector,
    @Inject(Authorization) private readonly authorization: Authorization,
    @Inject(ModuleRef) private readonly moduleRef: ModuleRef,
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

    const { relation, idParam, carriedFor, refusal } = requirement;
    const id = params[idParam] as string;
    const named = { type: carriedFor?.element ?? requirement.resource, id };

    const resourceId = carriedFor ? await this.locate(carriedFor.locator, named) : id;
    if (resourceId === null) throw resourceNotFound(named);

    const resource = { type: requirement.resource, id: resourceId };
    if (await this.authorization.check({ userId: user.id, relation, resource })) {
      return true;
    }

    if (
      refusal &&
      (await this.authorization.check({ userId: user.id, relation: refusal.ifAlso, resource }))
    ) {
      throw insufficientRight(refusal.code, named);
    }
    throw resourceNotFound(named);
  }

  private locate(locator: ResourceLocator, element: Resource): Promise<string | null> {
    return this.moduleRef.get(locator, { strict: false }).execute(element);
  }
}

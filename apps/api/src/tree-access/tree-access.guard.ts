import type { CanActivate, ExecutionContext } from '@nestjs/common';
import { Inject, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { rightCovers, TreePlaces } from '@org/tree-access';
import { ownerOnly, unauthenticated, writeRightRequired } from '../http/api-error';
import type { TreeAccessRequest } from './tree-access.decorators';
import { TreeAccessDeclared } from './tree-access.decorators';

/**
 * Garde globale, après celle des rôles : le droit d'un collaborateur se vérifie ici, à l'entrée de
 * l'API, et ni le domaine objectif ni le domaine collaboration n'en savent rien
 * (docs/adr/0012-collaboration-sur-un-objectif.md).
 *
 * Sur une route qui déclare `@TreeAccess`, elle demande à `TreePlaces` (`libs/tree-access`) la place
 * de la personne sur l'arbre visé :
 * - un collaborateur dont le droit suffit : la commande recevra le propriétaire de l'arbre
 *   (`@OwnerId()`), l'`ownerId` que le domaine attend déjà ;
 * - un collaborateur dont le droit ne suffit pas : `403 WRITE_RIGHT_REQUIRED` ou `403 OWNER_ONLY` ;
 * - le propriétaire, ou une personne étrangère à l'arbre : rien ne change, le domaine répond.
 *
 * Elle ne décide rien elle-même : la place et ce qu'un droit couvre viennent de la lib, elle les
 * traduit en HTTP. Une lecture de plus par requête sur ces routes ; une panne de cette lecture
 * remonte en 500.
 */
@Injectable()
export class TreeAccessGuard implements CanActivate {
  constructor(
    @Inject(Reflector) private readonly reflector: Reflector,
    @Inject(TreePlaces) private readonly places: TreePlaces,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    // La route seulement, jamais son contrôleur : chaque route dit elle-même ce qu'elle exige.
    const declaration = this.reflector.get(TreeAccessDeclared, context.getHandler());
    if (!declaration) return true;

    const request = context.switchToHttp().getRequest<TreeAccessRequest>();
    const { user } = request;
    if (!user) throw unauthenticated();

    const param: unknown = request.params[declaration.param];
    const elementId = typeof param === 'string' ? param.trim() : '';
    if (!elementId) return true;

    const place = await this.places.of(user.id, elementId);
    if (place.type === 'owner' || place.type === 'none') return true;

    if (!rightCovers(place.type, declaration.requires)) {
      throw declaration.requires === 'owner' ? ownerOnly() : writeRightRequired();
    }

    request.treeOwnerId = place.ownerId;
    return true;
  }
}

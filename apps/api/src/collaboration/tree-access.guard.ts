import type { CanActivate, ExecutionContext } from '@nestjs/common';
import { Inject, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { CollaborationRight } from '@org/collaboration';
import { TreePlaces } from '@org/collaboration';
import { ownerOnly, unauthenticated, writeRightRequired } from '../http/api-error';
import type { TreeAccessRequest, TreeRequirement } from './tree-access.decorators';
import { TreeAccessDeclared } from './tree-access.decorators';

/**
 * Garde globale, après celle des rôles : le droit d'un collaborateur se vérifie ici, à l'entrée de
 * l'API, et le domaine objectif n'en sait rien (docs/adr/0012-collaboration-sur-un-objectif.md).
 *
 * Sur une route qui déclare `@TreeAccess`, elle demande à `collaboration` la place de la personne
 * sur l'arbre visé :
 * - un collaborateur dont le droit suffit : la commande recevra le propriétaire de l'arbre
 *   (`@OwnerId()`), l'`ownerId` que le domaine attend déjà ;
 * - un collaborateur dont le droit ne suffit pas : `403 WRITE_RIGHT_REQUIRED` ou `403 OWNER_ONLY` ;
 * - le propriétaire, ou une personne étrangère à l'arbre : rien ne change, le domaine répond.
 *
 * Une lecture de plus par requête sur ces routes ; une panne de cette lecture remonte en 500.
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

    if (!suffices(place.type, declaration.requires)) {
      throw declaration.requires === 'owner' ? ownerOnly() : writeRightRequired();
    }

    request.treeOwnerId = place.ownerId;
    return true;
  }
}

/** Le droit d'un collaborateur couvre-t-il ce que la route exige ? Jamais ce qui revient au propriétaire. */
function suffices(right: CollaborationRight, requires: TreeRequirement): boolean {
  switch (requires) {
    case 'read':
      return true;
    case 'write':
      return right === 'write';
    case 'owner':
      return false;
  }
}

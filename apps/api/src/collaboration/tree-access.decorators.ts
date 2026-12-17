import type { ExecutionContext } from '@nestjs/common';
import { createParamDecorator } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { AuthenticatedRequest } from '../auth/authenticated-request';
import { unauthenticated } from '../http/api-error';

/**
 * Ce qu'une route exige de la personne sur l'arbre qu'elle vise : `read` (le voir), `write` (y créer
 * ou y changer) ou `owner` (ce que le propriétaire reste seul à faire : effacer, inviter, annuler une
 * invitation, changer un droit, retirer un collaborateur).
 */
export type TreeRequirement = 'read' | 'write' | 'owner';

/** Le paramètre de la route qui porte l'id de l'objectif, de l'étape ou du pas visé. */
export type TreeParam = 'objectiveId' | 'taskId';

export type TreeAccessDeclaration = { requires: TreeRequirement; param: TreeParam };

/** Ce que la garde lit sur la route. Se pose avec `@TreeAccess`. */
export const TreeAccessDeclared = Reflector.createDecorator<TreeAccessDeclaration>();

/**
 * Déclarer ce qu'une route exige sur l'arbre que désigne un de ses paramètres
 * (docs/adr/0012-collaboration-sur-un-objectif.md) : `@TreeAccess('write', 'objectiveId')`. La garde
 * `TreeAccessGuard` ouvre alors la route au collaborateur dont le droit suffit, et la commande
 * reçoit le propriétaire de l'arbre par `@OwnerId()`.
 *
 * Une route qui vise un arbre sans cette déclaration reste fermée aux collaborateurs : ils y sont
 * des étrangers, et le domaine leur répond 404. Un oubli ne peut pas ouvrir un accès.
 */
export const TreeAccess = (requires: TreeRequirement, param: TreeParam) =>
  TreeAccessDeclared({ requires, param });

/** La requête après `TreeAccessGuard` : le propriétaire de l'arbre, pour un collaborateur admis. */
export type TreeAccessRequest = AuthenticatedRequest & {
  /** Posé par la garde seulement quand la personne est un collaborateur dont le droit suffit. */
  treeOwnerId?: string;
};

/**
 * L'`ownerId` à donner à la commande : le propriétaire de l'arbre quand la garde a reconnu un
 * collaborateur dont le droit suffit, sinon la personne connectée. Le propriétaire reçoit donc son
 * propre id, et une personne étrangère le sien : le domaine lui répond 404, comme avant.
 *
 * Sur une route sans `@TreeAccess`, c'est toujours la personne connectée.
 */
export const OwnerId = createParamDecorator((_: unknown, context: ExecutionContext): string => {
  const { user, treeOwnerId } = context.switchToHttp().getRequest<TreeAccessRequest>();
  if (!user) throw unauthenticated();
  return treeOwnerId ?? user.id;
});

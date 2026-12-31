import type { GetMainObjectiveIdQueryInput } from '@org/objective';
import { GetMainObjectiveIdQuery } from '@org/objective';
import { RequiresAccess } from '../authorization/authorization.guard';

/**
 * Réserver une route à qui peut écrire dans l'arbre de l'élément de l'URL : son propriétaire et ses collaborateurs
 * en écriture. Le droit porte sur l'objectif principal, que l'élément soit un pas, une étape ou l'objectif lui-même.
 * Un lecteur reçoit `403 WRITE_RIGHT_REQUIRED` ; une personne extérieure, `404` sous le code de l'élément.
 */
export const RequiresWriteInTree = (element: GetMainObjectiveIdQueryInput['type'], idParam: string) =>
  RequiresAccess({
    resource: 'objective',
    relation: 'can_write',
    idParam,
    carriedFor: { element, locator: GetMainObjectiveIdQuery },
    refusal: { ifAlso: 'can_view', code: 'WRITE_RIGHT_REQUIRED' },
  });

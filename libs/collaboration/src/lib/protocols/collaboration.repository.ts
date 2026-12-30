import { Collaboration, SharedResource } from '../models/collaboration';

/**
 * Port de persistance des collaborations, et de ce qu'elles ont à savoir du propriétaire.
 *
 * Il ne dit pas qui peut y toucher : cela se décide avant, à l'entrée de l'API
 * (docs/adr/0015-openfga-decide-de-l-acces.md).
 */
export abstract class CollaborationRepository {
  /** Cette personne est-elle propriétaire de la ressource ? Une panne lève une erreur. */
  abstract isOwner(userId: string, resource: SharedResource): Promise<boolean>;

  /**
   * La collaboration de cette personne sur la ressource ; `null` si elle n'y collabore pas, ou plus. Une
   * panne lève une erreur.
   */
  abstract find(userId: string, resource: SharedResource): Promise<Collaboration | null>;

  /** Effacer cette collaboration. Si elle a déjà pris fin, rien ne change ; une panne lève une erreur. */
  abstract delete(collaboration: Collaboration): Promise<void>;
}

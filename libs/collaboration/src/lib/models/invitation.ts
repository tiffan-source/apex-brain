import { CollaborationRight } from './right';

/**
 * La proposition faite à une adresse e-mail de collaborer à un objectif principal. Elle vise une
 * adresse, pas un compte, et attend sans expirer : acceptée, elle devient une collaboration ;
 * refusée ou annulée, elle disparaît.
 */
export type Invitation = {
  id: string;
  /** L'objectif principal proposé. */
  objectiveId: string;
  /** L'adresse invitée, en minuscules et sans espaces autour (`normalizeEmail`). */
  email: string;
  /** Le droit proposé. */
  right: CollaborationRight;
  createdAt: Date;
};

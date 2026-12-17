import { CollaborationRight } from './right';

/**
 * Le lien entre un collaborateur et un objectif partagé, avec son droit. Il naît quand une
 * invitation est acceptée et prend fin quand le collaborateur quitte l'objectif ou en est retiré.
 */
export type Collaboration = {
  /** L'objectif principal partagé. */
  objectiveId: string;
  /** La personne qui collabore : jamais le propriétaire. */
  collaboratorId: string;
  right: CollaborationRight;
  /** Le moment où l'invitation a été acceptée. */
  createdAt: Date;
};

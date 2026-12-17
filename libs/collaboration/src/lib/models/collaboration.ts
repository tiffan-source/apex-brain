import { CollaborationRight } from './right';

/**
 * Le lien entre un collaborateur et un objectif partagé, avec son droit. Il naît quand une
 * invitation est acceptée (`Invitation.accept`) et prend fin quand le collaborateur quitte l'objectif
 * ou en est retiré.
 */
export class Collaboration {
  private readonly _objectiveId: string;
  private readonly _collaboratorId: string;
  private _right: CollaborationRight;
  private readonly _createdAt: Date;

  constructor(objectiveId: string, collaboratorId: string, right: CollaborationRight, createdAt: Date) {
    this._objectiveId = objectiveId;
    this._collaboratorId = collaboratorId;
    this._right = right;
    this._createdAt = createdAt;
  }

  /** L'objectif principal partagé. */
  get objectiveId(): string {
    return this._objectiveId;
  }

  /** La personne qui collabore : jamais le propriétaire. */
  get collaboratorId(): string {
    return this._collaboratorId;
  }

  /** Son droit, valable sur tout l'arbre de l'objectif partagé. */
  get right(): CollaborationRight {
    return this._right;
  }

  /** Le moment où l'invitation a été acceptée. */
  get createdAt(): Date {
    return this._createdAt;
  }

  /** Passer de la lecture à l'écriture, ou l'inverse. Redonner le même droit ne change rien. */
  changeRight(right: CollaborationRight): void {
    this._right = right;
  }
}

import { Collaboration } from './collaboration';
import { normalizeEmail } from '../utils/email-address';
import { CollaborationRight } from './right';

/**
 * La proposition faite à une adresse e-mail de collaborer à un objectif principal. Elle vise une
 * adresse, pas un compte, et attend sans expirer : acceptée, elle devient une collaboration ;
 * refusée ou annulée, elle disparaît. Son droit ne change pas : on l'annule et on réinvite.
 */
export class Invitation {
  private readonly _id: string;
  private readonly _objectiveId: string;
  private readonly _email: string;
  private readonly _right: CollaborationRight;
  private readonly _createdAt: Date;

  constructor(id: string, objectiveId: string, email: string, right: CollaborationRight, createdAt: Date) {
    this._id = id;
    this._objectiveId = objectiveId;
    // Deux écritures d'une même adresse sont la même adresse : elle est tenue sous sa forme normale.
    this._email = normalizeEmail(email);
    this._right = right;
    this._createdAt = createdAt;
  }

  get id(): string {
    return this._id;
  }

  /** L'objectif principal proposé. */
  get objectiveId(): string {
    return this._objectiveId;
  }

  /** L'adresse invitée, en minuscules et sans espaces autour (`normalizeEmail`). */
  get email(): string {
    return this._email;
  }

  /** Le droit proposé. */
  get right(): CollaborationRight {
    return this._right;
  }

  get createdAt(): Date {
    return this._createdAt;
  }

  /** Vise-t-elle cette adresse, quelle que soit la façon dont elle est écrite ? */
  isSentTo(email: string): boolean {
    return this._email === normalizeEmail(email);
  }

  /** Accepter : la personne devient collaborateur de l'objectif, avec le droit proposé. */
  accept(collaboratorId: string, acceptedAt: Date): Collaboration {
    return new Collaboration(this._objectiveId, collaboratorId, this._right, acceptedAt);
  }
}

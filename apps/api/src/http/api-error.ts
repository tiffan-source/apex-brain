import { HttpException, HttpStatus } from '@nestjs/common';
import type { AkariQuota } from '@org/akari-access';
import type { ResultError } from '@org/chore';
import { UNKNOWN_ERROR } from '@org/chore';

/** Le corps de toute réponse d'erreur de l'API. */
export type ApiErrorBody = {
  error: {
    /** Code stable : les clients choisissent leur phrase d'après lui. */
    code: string;
    /** Message technique (en anglais), pour les journaux et le débogage : jamais à afficher tel quel. */
    message: string;
    /**
     * Le détail : les champs refusés (`VALIDATION_ERROR`), le quota épuisé (`AKARI_QUOTA_EXCEEDED`).
     */
    details?: Array<{ path: string; message: string }> | Record<string, unknown>;
  };
};

/** Le statut HTTP de chaque code d'erreur du domaine et de l'API. */
export const ERROR_STATUS: Readonly<Record<string, HttpStatus>> = {
  VALIDATION_ERROR: HttpStatus.BAD_REQUEST,
  BAD_REQUEST: HttpStatus.BAD_REQUEST,
  WEAK_PASSWORD: HttpStatus.BAD_REQUEST,
  INVALID_EMAIL: HttpStatus.BAD_REQUEST,
  UNAUTHENTICATED: HttpStatus.UNAUTHORIZED,
  INVALID_CREDENTIALS: HttpStatus.UNAUTHORIZED,
  INVALID_SESSION: HttpStatus.UNAUTHORIZED,
  EMAIL_NOT_CONFIRMED: HttpStatus.FORBIDDEN,
  FORBIDDEN: HttpStatus.FORBIDDEN,
  AKARI_QUOTA_EXCEEDED: HttpStatus.FORBIDDEN,
  WRITE_RIGHT_REQUIRED: HttpStatus.FORBIDDEN,
  OWNER_ONLY: HttpStatus.FORBIDDEN,
  NOT_FOUND: HttpStatus.NOT_FOUND,
  OBJECTIVE_NOT_FOUND: HttpStatus.NOT_FOUND,
  TASK_NOT_FOUND: HttpStatus.NOT_FOUND,
  CONVERSATION_NOT_FOUND: HttpStatus.NOT_FOUND,
  INVITATION_NOT_FOUND: HttpStatus.NOT_FOUND,
  COLLABORATOR_NOT_FOUND: HttpStatus.NOT_FOUND,
  USER_ALREADY_EXIST: HttpStatus.CONFLICT,
  WORKFLOW_BUSY: HttpStatus.CONFLICT,
  NO_PENDING_PERMISSION: HttpStatus.CONFLICT,
  CANNOT_INVITE_YOURSELF: HttpStatus.CONFLICT,
  ALREADY_INVITED: HttpStatus.CONFLICT,
  ALREADY_COLLABORATOR: HttpStatus.CONFLICT,
  NOT_A_MAIN_OBJECTIVE: HttpStatus.CONFLICT,
  OWNER_CANNOT_LEAVE: HttpStatus.CONFLICT,
  PAYLOAD_TOO_LARGE: HttpStatus.PAYLOAD_TOO_LARGE,
  TOO_MANY_REQUESTS: HttpStatus.TOO_MANY_REQUESTS,
  FAIL_TO_SAVE_OBJECTIVE: HttpStatus.INTERNAL_SERVER_ERROR,
  FAIL_TO_SAVE_TASK: HttpStatus.INTERNAL_SERVER_ERROR,
  FAIL_TO_SEND_INVITATION: HttpStatus.INTERNAL_SERVER_ERROR,
  [UNKNOWN_ERROR]: HttpStatus.INTERNAL_SERVER_ERROR,
};

export function statusOfCode(code: string): HttpStatus {
  return ERROR_STATUS[code] ?? HttpStatus.INTERNAL_SERVER_ERROR;
}

/**
 * L'échec d'un cas d'usage (ou de l'API) qui remonte jusqu'au filtre d'exceptions : son code
 * choisit le statut HTTP.
 */
export class DomainFailureException extends HttpException {
  /**
   * `details` part dans la réponse, tel quel : à ne donner que pour un code dont le contrat les
   * décrit (`AKARI_QUOTA_EXCEEDED`). Sans lui, les `metadata` de l'erreur ne sont pas renvoyées.
   */
  constructor(
    readonly failure: ResultError,
    readonly details?: Record<string, unknown>,
  ) {
    super(failure.message, statusOfCode(failure.code));
  }
}

/** La requête n'a pas de jeton valide. */
export function unauthenticated(): DomainFailureException {
  return new DomainFailureException({ code: 'UNAUTHENTICATED', message: 'Missing or invalid access token' });
}

/** La personne est connectée, mais aucun de ses rôles n'ouvre cette route. */
export function forbidden(): DomainFailureException {
  return new DomainFailureException({
    code: 'FORBIDDEN',
    message: 'None of your roles grants access to this route',
  });
}

/** Un collaborateur en lecture a tenté de créer ou de changer quelque chose dans l'arbre partagé. */
export function writeRightRequired(): DomainFailureException {
  return new DomainFailureException({
    code: 'WRITE_RIGHT_REQUIRED',
    message: 'Your right on this shared objective is read: this route requires the write right',
  });
}

/** Un collaborateur, quel que soit son droit, a tenté un geste que seul le propriétaire peut faire. */
export function ownerOnly(): DomainFailureException {
  return new DomainFailureException({
    code: 'OWNER_ONLY',
    message: 'Only the owner of this shared objective can do this',
  });
}

/** La personne a envoyé tous les messages que la règle de ses rôles lui accorde dans la fenêtre. */
export function akariQuotaExceeded(quota: AkariQuota): DomainFailureException {
  return new DomainFailureException(
    {
      code: 'AKARI_QUOTA_EXCEEDED',
      message: `Akari message quota exceeded (${quota.used}/${quota.limit}, window ${quota.window})`,
    },
    {
      limit: quota.limit,
      used: quota.used,
      window: quota.window,
      resetsAt: quota.resetsAt?.toISOString() ?? null,
    },
  );
}

/** Le corps, les paramètres ou la requête ne respectent pas le contrat. */
export class RequestValidationException extends HttpException {
  constructor(readonly details: Array<{ path: string; message: string }>) {
    super('Invalid request', HttpStatus.BAD_REQUEST);
  }
}

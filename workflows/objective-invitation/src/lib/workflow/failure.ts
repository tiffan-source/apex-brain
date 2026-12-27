import { CoreError, ResultError, UNKNOWN_ERROR } from '@org/chore';

/** Pourquoi une demande a échoué, telle que l'état d'une machine la garde. */
export type Failure = Pick<ResultError, 'code' | 'message'>;

/** L'erreur d'une étape : un refus du métier garde son code, tout le reste est une panne. */
export const toFailure = (error: unknown): Failure => ({
  code: error instanceof CoreError ? error.code : UNKNOWN_ERROR,
  message: error instanceof Error ? error.message : String(error),
});

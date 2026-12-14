/**
 * Un événement de l'application : un fait, dans son enveloppe. Rien que des données JSON, pour que tout
 * transport puisse le porter sans connaître ce qu'il contient.
 *
 * L'enveloppe ne dit rien de plus que ces trois champs. Ce qu'il faut pour comprendre le fait (la personne,
 * l'objectif, une date…) est dans sa charge, sous un nom du métier : chaque domaine ou workflow déclare ses
 * événements avec leur nom et leur charge.
 *
 *     type TurnSucceededEvent = BusEvent<'ai-assistant.turn.succeeded', { userId: string; … }>;
 */
export type BusEvent<TType extends string = string, TPayload = unknown> = {
  /** Unique : qui consomme l'événement peut s'en servir pour ne pas le traiter deux fois. */
  id: string;
  /** `<contexte>.<fait>` : `ai-assistant.turn.succeeded`. Le nom dit d'où vient l'événement. */
  type: TType;
  payload: TPayload;
};

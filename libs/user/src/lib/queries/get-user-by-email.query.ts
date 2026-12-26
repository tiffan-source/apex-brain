export type GetUserByEmailQueryInput = {
  /** Comparée sans les majuscules ni les espaces autour. */
  email: string;
};

/** L'id seulement : qui demande n'apprend ni les rôles de la personne, ni si son adresse est confirmée. */
export type GetUserByEmailQueryOutput = { id: string };

/** La personne qui a un compte à cette adresse ; `null` si aucune. */
export abstract class GetUserByEmailQuery {
  abstract execute(input: GetUserByEmailQueryInput): Promise<GetUserByEmailQueryOutput | null>;
}

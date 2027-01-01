export type GetUserByEmailQueryInput = {
  /** Comparée sans les majuscules ni les espaces autour. */
  email: string;
};

/** L'id seulement : qui demande n'apprend pas les rôles de la personne. */
export type GetUserByEmailQueryOutput = { id: string };

/**
 * La personne dont c'est l'adresse confirmée ; `null` si aucune. Un compte qui n'a pas confirmé la sienne ne compte
 * pas : rien ne dit qu'elle est à lui.
 */
export abstract class GetUserByEmailQuery {
  abstract execute(input: GetUserByEmailQueryInput): Promise<GetUserByEmailQueryOutput | null>;
}

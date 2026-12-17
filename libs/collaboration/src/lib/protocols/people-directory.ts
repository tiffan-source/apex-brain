/** Une personne telle que la collaboration la voit : jamais ses rôles. */
export type Person = {
  id: string;
  /** Son nom affiché ; son adresse quand elle n'en a pas donné. */
  name: string;
  email: string;
  /** Elle a prouvé que l'adresse est à elle : seule une adresse confirmée reçoit des invitations. */
  emailConfirmed: boolean;
};

/**
 * L'annuaire des personnes : la collaboration y lit le nom et l'adresse de quelqu'un, et y cherche
 * le compte d'une adresse invitée. C'est la seule source de l'adresse confirmée d'une personne :
 * elle ne vient jamais du corps d'une requête.
 */
export abstract class PeopleDirectory {
  /** Le nom et l'adresse d'une personne ; `null` si le compte n'existe pas. */
  abstract findById(personId: string): Promise<Person | null>;

  /**
   * Le compte dont l'adresse **confirmée** est celle-ci, sans tenir compte de la casse ni des
   * espaces autour ; `null` si aucun compte n'a cette adresse, ou s'il ne l'a pas confirmée.
   */
  abstract findConfirmedByEmail(email: string): Promise<Person | null>;
}

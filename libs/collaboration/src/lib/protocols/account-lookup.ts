/**
 * Ce que la collaboration demande aux comptes d'Apex : le compte qui porte une adresse, s'il y en a
 * un. Elle n'en lit rien d'autre. Confirmer qu'une adresse appartient à son titulaire est l'affaire du
 * fournisseur d'identité, pas de la collaboration.
 */
export abstract class AccountLookup {
  /**
   * L'id du compte de cette adresse, sans tenir compte de la casse ni des espaces autour ; `null` si
   * aucun compte ne la porte.
   */
  abstract findIdByEmail(email: string): Promise<string | null>;
}

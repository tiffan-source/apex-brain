/**
 * La forme sous laquelle deux adresses se comparent : sans les espaces autour, en minuscules. Une
 * adresse écrite avec d'autres majuscules est la même adresse.
 */
export function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

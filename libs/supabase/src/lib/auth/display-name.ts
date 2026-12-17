/**
 * Le nom qu'une personne s'est donné, lu dans ses métadonnées Supabase (`user_metadata`). `undefined`
 * si elle n'en a pas donné : l'API montre alors son adresse.
 */
export function displayNameOf(metadata: Record<string, unknown> | undefined): string | undefined {
  const candidate = metadata?.['display_name'] ?? metadata?.['full_name'] ?? metadata?.['name'];
  return typeof candidate === 'string' && candidate.trim() ? candidate.trim() : undefined;
}

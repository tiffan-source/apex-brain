# supabase

Adaptateurs Supabase : repositories et queries du domaine objectif, conversation, authentification,
et collaboration (invitations et collaborations, lectures des objectifs partagés) ; le compte d'une
adresse, un port du workflow d'invitation (`@org/collaboration-invitation`) ; et à qui est l'arbre
d'un élément, un port du mécanisme d'accès (`@org/tree-access`).

Le serveur contourne la RLS : chaque chemin d'accès filtre lui-même sur une personne
([ADR 0002](../../docs/adr/0002-acces-aux-donnees.md)), et a son test d'isolation dans
`src/integration/` (contre le Supabase local seulement, `SUPABASE_INTEGRATION=1`).

- Tests : `npx nx vite:test supabase`
- Lint : `npx nx lint supabase`
- Types : `npx nx typecheck supabase`

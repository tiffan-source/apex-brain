# user

La personne dans Apex : modèle `User` et ses rôles (`Role`). Ne sait pas comment on se connecte
(`libs/auth` en dépend, pas l'inverse), et les domaines métier ne la voient pas : ils ne reçoivent
que l'id du propriétaire (tag `type:identity`, voir `docs/adr/0008-roles.md`). Un workflow peut l'importer, pour retrouver une
personne : `GetUserByEmailQuery` rend l'id du compte dont c'est l'adresse confirmée, et rien d'autre.

- Tests : `npx nx vite:test user`
- Lint : `npx nx lint user`
- Types : `npx nx typecheck user`

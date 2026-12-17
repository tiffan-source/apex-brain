# resend

Adaptateur Resend du port `InvitationMailer` de `collaboration` : l'e-mail qui invite le titulaire
d'une adresse sans compte à rejoindre Apex
([ADR 0012](../../docs/adr/0012-collaboration-sur-un-objectif.md)).

Il appelle l'API HTTP de Resend (`POST /emails`) avec `fetch`, sans SDK : la clé dans
`Authorization`, un délai maximal, et une erreur qui cite le statut et le message de Resend, jamais
la clé. Le texte de l'e-mail (sujet, version texte, version HTML) est dans `invitation-email.ts`.
Les tests tournent face à un faux serveur HTTP : aucun n'envoie d'e-mail.

Configuration : `RESEND_API_KEY`, `INVITATION_EMAIL_FROM` (un expéditeur sur un domaine vérifié chez
Resend) et `WEB_CLIENT_URL` (le lien proposé dans l'e-mail). `INVITATION_MAILER=memory` remplace cet
adaptateur par une boîte d'envoi en mémoire.

- Tests : `npx nx vite:test resend`
- Lint : `npx nx lint resend`
- Types : `npx nx typecheck resend`

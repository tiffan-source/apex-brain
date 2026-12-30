# resend

L'adaptateur [Resend](https://resend.com/docs/api-reference/introduction) du port `EmailSender` (`libs/email`). Il
appelle l'API HTTP directement, sans SDK.

L'API le choisit avec `EMAIL_SENDER=resend` (la valeur par défaut), et demande alors `RESEND_API_KEY`, `EMAIL_FROM`
(une adresse d'un domaine vérifié chez Resend) et `WEB_APP_URL`. En local, `EMAIL_SENDER=memory` n'envoie rien.

- Tests : `npx nx vite:test resend` (face à un faux serveur HTTP : aucun e-mail ne part)
- Lint : `npx nx lint resend`
- Types : `npx nx typecheck resend`

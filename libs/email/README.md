# email

L'envoi d'e-mails, vu du code ([ADR 0016](../../docs/adr/0016-invitation-generique-workflow-par-ressource.md)). Un
mécanisme transversal (tag `type:runtime`), comme `authorization` : l'API et les workflows peuvent s'en servir, le
métier non. La lib ne connaît aucun message en particulier : qui envoie écrit le sien.

- `EmailSender` : le port. En production, Resend l'implémente (`libs/resend`).
- `InMemoryEmailSender` : une boîte d'envoi en mémoire (`sent`), d'où rien ne part. Pour les tests, et pour le
  développement (`EMAIL_SENDER=memory`).

- Lint : `npx nx lint email`
- Types : `npx nx typecheck email`

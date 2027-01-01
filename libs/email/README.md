# email

L'envoi d'e-mails, vu du code ([ADR 0016](../../docs/adr/0016-invitation-generique-workflow-par-ressource.md)). Un
mécanisme transversal (tag `type:runtime`), comme `authorization` : l'API et les workflows peuvent s'en servir, le
métier non. La lib ne connaît aucun message en particulier : qui envoie apporte le sien.

- `compose(template, variables)` : remplit les `{{nom}}` du sujet, du texte et du HTML. Le dictionnaire est libre ; une
  variable sans valeur lève une erreur qui la nomme.
- `EmailSender` : le port. En production, Resend l'implémente (`libs/resend`).
- `InMemoryEmailSender` : une boîte d'envoi en mémoire (`sent`), d'où rien ne part. Pour les tests, et pour le
  développement (`EMAIL_SENDER=memory`).

- Tests : `npx nx vite:test email`
- Lint : `npx nx lint email`
- Types : `npx nx typecheck email`

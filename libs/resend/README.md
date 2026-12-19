# resend

Adaptateur Resend du port `EmailSender` du workflow d'invitation
(`@org/collaboration-invitation`) : il envoie un e-mail déjà rédigé, tel quel
([ADR 0012](../../docs/adr/0012-collaboration-sur-un-objectif.md)). Rien de métier ici : le
texte, la mise en forme et le lien de l'e-mail d'invitation viennent de son modèle dans Firestore
(`FirebaseInvitationEmailComposer`, `libs/firebase`).

Il appelle l'API HTTP de Resend (`POST /emails`) avec `fetch`, sans SDK : la clé dans
`Authorization`, un délai maximal, et une erreur qui cite le statut et le message de Resend, jamais
la clé. Les tests tournent face à un faux serveur HTTP : aucun n'envoie d'e-mail.

Configuration : `RESEND_API_KEY` et `INVITATION_EMAIL_FROM` (un expéditeur sur un domaine vérifié
chez Resend). `INVITATION_MAILER=memory` remplace cet adaptateur par une boîte d'envoi en mémoire.

- Tests : `npx nx vite:test resend`
- Lint : `npx nx lint resend`
- Types : `npx nx typecheck resend`

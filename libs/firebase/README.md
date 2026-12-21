# firebase

Les adaptateurs Firestore (`firebase-admin`) :

- `FirebaseWorkflowStateStore` : le port `WorkflowStateStore` du runtime des workflows
  (`@org/workflow-runtime`), pour les états de l'assistant (collection `workflow-states`).
- `FirebaseInvitationStateStore` : le même port, pour les états du workflow d'invitation
  (`@org/collaboration-invitation`), dans une collection à lui : `collaboration-invitation-states`,
  un document par demande d'invitation. L'état d'une invitation terminée y reste : la demande, son
  issue (`value` : `Invited` ou `NotInvited`) et, quand elle n'a pas abouti, pourquoi
  (`failureCode`). Rien ne purge ces documents, qui portent l'adresse invitée et l'e-mail rédigé :
  les règles de sécurité Firestore doivent refuser cette collection à tout client (le serveur passe
  par le SDK Admin, qu'elles ne concernent pas).
- `FirebaseAkariRuleSource` et `FirebaseAkariUsageJournal` : les ports de `@org/akari-access`, pour
  les règles d'Akari (collection `akari-rules`, un document par rôle, réglé à la main dans la
  console) et son journal d'usage (collection `akari-usages`, un document par tour réussi). Voir
  [l'ADR 0009](../../docs/adr/0009-droits-akari.md), qui porte aussi la procédure de mise en
  production.
- `FirebaseInvitationEmailComposer` : le port `InvitationEmailComposer` du workflow d'invitation
  (`@org/collaboration-invitation`). Il rédige l'e-mail d'invitation d'après son modèle, le
  document `email-templates/collaboration-invitation`, réglé à la main dans la console et relu à
  chaque invitation ([ADR 0012](../../docs/adr/0012-collaboration-sur-un-objectif.md)).

`firestore.indexes.json` déclare les index composites dont ces requêtes ont besoin (`firebase.json`,
à la racine, le désigne à la CLI Firebase). Les tests tournent sur une Firestore simulée
(`src/lib/testing/fake-firestore.ts`) qui n'a que ces index et refuse, comme la vraie, une requête
qu'aucun ne sert : une requête et sa déclaration changent ensemble.

- Tests : `npx nx vite:test firebase`
- Lint : `npx nx lint firebase`
- Types : `npx nx typecheck firebase`

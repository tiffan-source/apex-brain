# ADR 0017 — Une collaboration a son propre workflow

- Statut : proposé
- Date : 2026-12-30

## Contexte

L'invitation finit quand l'invité accepte ([ADR 0016](./0016-invitation-generique-workflow-par-ressource.md)). La
collaboration commence là : le propriétaire peut y mettre fin (étape 12), le collaborateur la quitter (13), et son
droit changer (22, 23). Une première version du retrait appelait `CollaborationService`, un acteur du workflow
d'invitation, directement depuis le contrôleur. Ce service servait alors à deux choses, et la règle
`COLLABORATOR_NOT_FOUND` se décidait dans la couche HTTP. Elle a été écartée.

## Décision

- **Un workflow à part**, `workflows/objective-collaboration`, pour ce qui arrive à une collaboration après
  l'acceptation. Il a ses protocoles d'acteurs, son service, ses erreurs et ses événements. Le workflow d'invitation ne
  garde que ce qu'il lui faut : savoir si une personne collabore, et l'ajouter.
- **Retirer** : `DELETE /v2/objectives/{objectiveId}/collaborators/{collaboratorId}` répond `202 { requestId }`, comme
  annuler une invitation, et non le `204` prévu par l'[ADR 0012](./0012-collaboration-sur-un-objectif.md). La machine
  vérifie que la personne collabore, puis efface ses relations. L'issue est
  `objective-collaboration.remove.succeeded` ou `.failed`.
- **Une instance par demande.** Rien n'attend entre deux demandes, et la relation d'OpenFGA est la collaboration :
  il n'y a pas d'état à garder en plus.
- **La permission est `can_remove_collaborator`**, que le propriétaire seul a. Reprendre `can_invite` donnerait le
  retrait à qui pourra un jour inviter sans être propriétaire. Aucun rôle n'est exigé (ADR 0012) : réduire un accès
  reste toujours possible.
- **`COLLABORATOR_NOT_FOUND`** pour qui ne collabore pas, ou plus, à cet objectif. Son propriétaire n'en est pas un
  collaborateur : il ne se retire pas.
- **Retirer efface tout droit de collaborateur**, pas seulement la lecture. Un workflow n'en importe pas un autre :
  chacun connaît donc les relations qui font un collaborateur. Un test contre OpenFGA donne à une personne toutes
  celles du modèle et échoue si le retrait en oublie une, par exemple quand l'écriture arrivera.

- **Changer le droit** : `PATCH /v2/objectives/{objectiveId}/collaborators/{collaboratorId}/change-right` prend
  `{ right }` (`read` ou `write`) et répond `202 { requestId }`. Une seule commande porte les deux sens (étapes 22 et
  23). Sa permission est `can_change_collaborator_right`, au propriétaire seul, sans rôle exigé.
- **Un collaborateur a une seule relation**, `reader` ou `writer`. Changer son droit remplace l'une par l'autre en une
  seule écriture d'OpenFGA, qui échoue si la première n'existe pas. C'est cet échec qui donne
  `COLLABORATOR_NOT_FOUND`, et non une vérification faite avant : entre les deux, un retrait pourrait passer, et la
  personne retirée redeviendrait collaboratrice. Pour la même raison, retirer efface toutes les relations en une seule
  écriture. Le port `Authorization` gagne pour cela `replaceRelationship` et `deleteRelationships`.

## Conséquences

- **L'effet est immédiat** : l'accès se demande à OpenFGA à chaque requête. La requête suivante de la personne retirée
  reçoit la réponse d'une personne étrangère. Activer le cache d'OpenFGA, éteint par défaut, retarderait cet effet.
- **Rien ne reste du retrait** : le propriétaire peut réinviter la personne aussitôt.
- **Une invitation oubliée peut redonner l'accès.** Si une acceptation a donné le droit sans réussir à effacer
  l'invitation (ADR 0016), la personne retirée peut l'accepter de nouveau, tant que le propriétaire ne l'a pas annulée.
- **Une demande interrompue par un arrêt du serveur est perdue**, sans événement : le propriétaire recommence.
- **L'issue ne sort pas encore du serveur** ([ADR 0014](./0014-temps-reel-un-flux-par-personne.md)). Un échec est
  journalisé.
- **À déployer** : écrire la nouvelle version du modèle dans OpenFGA et donner son id à l'API (`FGA_MODEL_ID`). Avec
  l'ancienne, retirer et changer un droit répondent `500`.

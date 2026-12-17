# Apex Brain

Le serveur d'Apex : il tient les objectifs des personnes, ce qu'elles y font, avec qui elles les partagent, et leurs conversations avec Akari. Ce glossaire fixe les mots du métier ; ceux de l'écran sont dans les glossaires des clients web et mobile.

## Langage

### Objectifs

**Personne** :
Quelqu'un qui a un compte Apex.
_Avoid_ : utilisateur, user

**Objectif principal** :
Un objectif qui n'est l'étape d'aucun autre. C'est lui qui porte l'arbre.
_Avoid_ : objectif racine, objectif parent

**Étape** :
Un objectif placé sous un objectif principal ou sous une autre étape.
_Avoid_ : sous-objectif

**Pas** :
Une chose concrète à faire, portée par un objectif ou une étape, faite ou non faite.
_Avoid_ : tâche

**Arbre** :
Un objectif principal avec toutes ses étapes et tous leurs pas.

### Collaboration

**Objectif partagé** :
Un objectif principal ouvert à au moins un collaborateur. Il se partage avec tout son arbre, jamais par étape ni par pas.

**Propriétaire** :
La personne qui a créé l'objectif. Il n'y en a qu'un et il ne change pas ; lui seul invite, règle les droits et efface. Tout ce que l'arbre contient lui appartient, quel que soit le participant qui l'a ajouté.
_Avoid_ : owner, auteur, créateur

**Collaborateur** :
Une personne qui a accepté l'invitation du propriétaire sur un objectif, avec un droit.
_Avoid_ : membre, invité (qui n'a pas encore répondu)

**Participant** :
Le propriétaire ou un collaborateur d'un objectif.
_Avoid_ : membre

**Collaboration** :
Le lien entre un collaborateur et un objectif partagé, avec son droit. Elle naît quand l'invité accepte et prend fin quand le collaborateur quitte l'objectif ou en est retiré.
_Avoid_ : adhésion, accès

**Invitation** :
La proposition que le propriétaire fait au titulaire d'une adresse e-mail de devenir collaborateur avec un droit. Elle vise l'adresse et non un compte, et attend sans expirer d'être acceptée, refusée ou annulée.

**Invité** :
Le titulaire de l'adresse visée par une invitation, tant qu'il n'a pas répondu. De l'objectif, il ne voit que le titre.
_Avoid_ : collaborateur (qui a accepté)

**Droit** :
Ce qu'un collaborateur peut faire sur un objectif partagé : lecture ou écriture. Il en a un seul, valable sur tout l'arbre.
_Avoid_ : rôle (celui d'un compte), permission, accord (celui qu'Akari demande)

**Lecture** :
Le droit de voir tout l'arbre, sans rien y changer.

**Écriture** :
Le droit de créer et de changer dans l'arbre, en plus de le voir. Il ne permet pas d'effacer.

### Gestes de la collaboration

**Inviter** :
Proposer au titulaire d'une adresse e-mail de collaborer à un objectif, avec un droit. Seul le propriétaire invite.
_Avoid_ : ajouter, partager avec

**Annuler** :
Reprendre une invitation à laquelle l'invité n'a pas encore répondu. Seul le propriétaire annule.
_Avoid_ : révoquer, supprimer

**Accepter** :
Pour l'invité, devenir collaborateur avec le droit proposé.

**Refuser** :
Pour l'invité, dire non à une invitation, qui disparaît. Le propriétaire peut inviter de nouveau.
_Avoid_ : décliner

**Changer le droit** :
Passer un collaborateur de la lecture à l'écriture, ou l'inverse. Seul le propriétaire le fait.

**Retirer** :
Mettre fin à la collaboration de quelqu'un, qui ne voit plus l'objectif. Seul le propriétaire retire un collaborateur.
_Avoid_ : supprimer, exclure, révoquer

**Quitter** :
Pour un collaborateur, mettre fin lui-même à sa collaboration.
_Avoid_ : se retirer

### Comptes

**Rôle** :
Ce qui distingue les comptes : standard, premium, admin. Il ouvre ou ferme un geste à une personne, quel que soit l'objectif.
_Avoid_ : droit (celui d'un collaborateur)

### Akari

**Conversation** :
L'échange entre un participant et Akari sur un objectif principal. Chaque participant a la sienne, que lui seul lit.
_Avoid_ : fil

**Accord** :
Le oui ou le non qu'une personne donne à Akari avant qu'il n'écrive dans l'arbre.
_Avoid_ : permission, droit

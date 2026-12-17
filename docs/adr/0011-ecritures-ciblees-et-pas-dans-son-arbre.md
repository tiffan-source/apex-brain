# ADR 0011 — Domaine objectif : des écritures ciblées, et un pas ne sort pas de son arbre

- Statut : accepté
- Date : 2026-12-16

## Contexte

Les commandes sur un objectif ou une étape (renommer, préciser, dater), l'ajout d'un pas ou d'une
étape, le déplacement d'un pas et les ajouts d'Akari chargent un sous-arbre, y changent une chose
et le réenregistrent en entier. Les commandes sur un pas (renommer, reprioriser, cocher, décocher)
réécrivent le pas entier. `docs/plan.md` le note déjà : une écriture commencée avant une autre
efface ce que l'autre a changé. Et comme l'enregistrement ne supprime jamais de ligne, un élément
effacé entre-temps réapparaît.

Avec une seule personne par arbre, la collision ne survient qu'entre ses deux appareils, ou entre
elle et Akari. La collaboration ([ADR 0012](./0012-collaboration-sur-un-objectif.md)) la rend
courante : plusieurs personnes travaillent au même arbre, en même temps.

Par ailleurs, `moveTask` accepte comme destination n'importe quel objectif ou étape de la
personne, y compris dans un autre arbre. L'écran web ne propose que les étapes du même objectif.

## Options

Jusqu'où cibler une écriture :

- **Par élément, tous ses champs** : ce que font déjà les commandes sur un pas. Deux gestes sur le
  même élément se gênent encore, même s'ils touchent des champs différents : Alice renomme un pas
  pendant que Bob le coche, et l'un des deux est perdu.
- **Par élément et par champ** : deux gestes ne se gênent que sur le même champ du même élément.

## Décision

- **Des écritures ciblées** : chaque commande écrit un seul élément, et seulement les champs
  qu'elle change. Renommer n'écrit que le titre, cocher n'écrit que « fait », ajouter insère une
  ligne, déplacer ne change que le porteur du pas. L'enregistrement de l'arbre entier disparaît
  des commandes et du service par lequel Akari écrit.
- **Sur le même champ du même élément, le dernier écrit l'emporte.** Rien ne détecte le conflit,
  ni ne prévient la personne dont le geste est recouvert.
- **Un pas ne sort pas de son arbre** : `moveTask` refuse une destination qui n'est pas dans
  l'arbre du pas, pour tout le monde. Elle répond `404 OBJECTIVE_NOT_FOUND`, comme une destination
  inconnue.

## Conséquences

- Ces deux règles sont celles du domaine objectif : elles ne parlent pas de collaboration et se
  livrent seules, avant elle. Elles en sont le prérequis
  ([ADR 0012](./0012-collaboration-sur-un-objectif.md)) : sans la première, les collaborateurs
  s'effacent les uns les autres ; sans la seconde, un collaborateur déplacerait un pas vers un
  autre objectif du propriétaire.
- Le port du dépôt d'objectifs change : il n'enregistre plus un arbre, il insère un élément ou en
  change des champs. Lire un sous-arbre entier reste possible, pour Akari.
- Une ligne effacée ne réapparaît plus : changer un élément qui n'existe plus répond `404`.
- `docs/api.md` dit aujourd'hui que `moveTask` déplace « vers une autre étape, un objectif, un
  ancêtre » : la destination se limite désormais à l'arbre du pas. L'écran web le fait déjà ;
  celui du mobile reste à vérifier.
- Laissé pour plus tard : mieux tolérer deux écritures croisées sur un même champ.

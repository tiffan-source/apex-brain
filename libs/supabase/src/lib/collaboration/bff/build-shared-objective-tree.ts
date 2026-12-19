import {
  GetSharedObjectiveTreeOutput,
  SharedObjective,
  SharedObjectiveShare,
  SharedObjectiveTreeNode,
  SharedObjectiveTreeTask,
} from '@org/collaboration/bff';

/** Un objectif ou une étape, à plat, tel qu'un adaptateur le lit. */
export type FlatSharedObjective = Omit<SharedObjectiveTreeNode, 'tasks' | 'subObjectives'> & {
  parentId: string | null;
};

/** Un pas, à plat, tel qu'un adaptateur le lit. */
export type FlatSharedTask = SharedObjectiveTreeTask & { objectiveId: string };

/**
 * Emboîter des lignes à plat (déjà triées) en arbres partagés : chaque pas sous qui le porte, chaque
 * étape sous son parent, et sur chaque objectif principal le droit de la personne et son
 * propriétaire (`shares`, par id d'objectif principal).
 *
 * Un objectif principal sans partage connu n'est pas rendu, ni rien de son arbre : cette lecture ne
 * montre jamais un arbre où la personne ne collabore pas. Une ligne dont le parent est absent de la
 * lecture est ignorée.
 *
 * Un outil de cet adaptateur, qui lit à plat : pas une partie du port, que d'autres implémentations
 * remplissent à leur façon. Ce que la lecture promet est vérifié par la suite de contrat
 * (`describeGetSharedObjectiveTreeQueryContract`, `@org/collaboration/testing`).
 */
export function buildSharedObjectiveTree(
  objectives: readonly FlatSharedObjective[],
  tasks: readonly FlatSharedTask[],
  shares: ReadonlyMap<string, SharedObjectiveShare>,
): GetSharedObjectiveTreeOutput {
  const nodes = new Map<string, SharedObjectiveTreeNode>();

  for (const { parentId: _parentId, ...objective } of objectives) {
    nodes.set(objective.id, { ...objective, tasks: [], subObjectives: [] });
  }

  for (const { objectiveId, ...task } of tasks) {
    nodes.get(objectiveId)?.tasks.push(task);
  }

  const roots: SharedObjective[] = [];
  for (const objective of objectives) {
    const node = nodes.get(objective.id) as SharedObjectiveTreeNode;
    if (objective.parentId) {
      nodes.get(objective.parentId)?.subObjectives.push(node);
      continue;
    }

    const share = shares.get(objective.id);
    if (share) roots.push({ ...node, right: share.right, owner: share.owner });
  }

  return { objectives: roots };
}

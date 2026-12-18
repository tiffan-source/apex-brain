import { SharedObjectiveShare } from '@org/collaboration/bff';
import { buildSharedObjectiveTree, FlatSharedObjective, FlatSharedTask } from './build-shared-objective-tree';

const objective = (id: string, parentId: string | null = null): FlatSharedObjective => ({
  id,
  title: `Objectif ${id}`,
  description: '',
  why: '',
  dueDate: null,
  done: false,
  parentId,
});

const task = (id: string, objectiveId: string): FlatSharedTask => ({
  id,
  title: `Pas ${id}`,
  importance: 3,
  urgency: 2,
  done: false,
  objectiveId,
});

const share = (right: 'read' | 'write', name: string): SharedObjectiveShare => ({
  right,
  owner: { name, email: `${name.toLowerCase()}@apex.test` },
});

describe('buildSharedObjectiveTree', () => {
  it('emboîte chaque arbre partagé et porte le droit et le propriétaire sur son objectif principal seulement', () => {
    const tree = buildSharedObjectiveTree(
      [objective('o1'), objective('s1', 'o1'), objective('s2', 's1')],
      [task('t1', 's2')],
      new Map([['o1', share('write', 'Alice')]]),
    );

    expect(tree.objectives).toHaveLength(1);
    const [o1] = tree.objectives;
    expect(o1).toMatchObject({
      id: 'o1',
      right: 'write',
      owner: { name: 'Alice', email: 'alice@apex.test' },
    });
    expect(o1.subObjectives[0].subObjectives[0]).toMatchObject({ id: 's2', tasks: [{ id: 't1' }] });
    expect(o1.subObjectives[0]).not.toHaveProperty('right');
    expect(o1).not.toHaveProperty('parentId');
    expect(o1.subObjectives[0].subObjectives[0].tasks[0]).not.toHaveProperty('objectiveId');
  });

  it('ne rend pas un objectif principal sans partage connu, ni rien de son arbre', () => {
    const tree = buildSharedObjectiveTree(
      [objective('o1'), objective('s1', 'o1'), objective('o2')],
      [task('t1', 's1')],
      new Map([['o2', share('read', 'Carol')]]),
    );

    expect(tree.objectives.map((node) => node.id)).toEqual(['o2']);
  });

  it("ignore une ligne dont le parent n'est pas dans la lecture, avec ce qu'elle porte", () => {
    const tree = buildSharedObjectiveTree(
      [objective('o1'), objective('orpheline', 'absent')],
      [task('t1', 'orpheline'), task('t2', 'absent')],
      new Map([['o1', share('read', 'Alice')]]),
    );

    expect(tree.objectives).toEqual([expect.objectContaining({ id: 'o1', tasks: [], subObjectives: [] })]);
  });
});

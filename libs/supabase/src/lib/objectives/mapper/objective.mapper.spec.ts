import { ObjectiveMapper, ObjectiveRow } from './objective.mapper';
import { TaskRow } from './task.mapper';

const objectiveRow = (row: Partial<ObjectiveRow> & { id: string }): ObjectiveRow => ({
  user_id: 'alice',
  title: `Objectif ${row.id}`,
  description: null,
  done: false,
  due_date: null,
  why: null,
  parent_id: null,
  ...row,
});

const taskRow = (row: Partial<TaskRow> & { id: string; objective_id: string }): TaskRow => ({
  user_id: 'alice',
  title: `Pas ${row.id}`,
  description: null,
  done: false,
  due_date: null,
  importance: 3,
  urgency: 2,
  ...row,
});

describe('ObjectiveMapper', () => {
  it("reconstruit l'arbre à partir des lignes, pas compris", () => {
    const rebuilt = ObjectiveMapper.toDomain(
      [
        objectiveRow({ id: 'o1', title: 'Courir un marathon', why: 'Pour moi' }),
        objectiveRow({ id: 's1', title: 'Préparer le corps', parent_id: 'o1' }),
      ],
      [
        taskRow({
          id: 't1',
          objective_id: 's1',
          title: 'Courir 5 km',
          description: 'Le dimanche',
          done: true,
          importance: 4,
        }),
      ],
      'o1',
    );

    expect(rebuilt?.why).toBe('Pour moi');
    expect(rebuilt?.subObjectives[0].parentId).toBe('o1');
    expect(rebuilt?.subObjectives[0].tasks[0]).toMatchObject({
      id: 't1',
      done: true,
      description: 'Le dimanche',
      importance: 4,
      objectiveId: 's1',
    });
  });

  it('reconstruit une étape demandée comme racine, en gardant son parent', () => {
    const rebuilt = ObjectiveMapper.toDomain(
      [objectiveRow({ id: 's1', parent_id: 'o1' }), objectiveRow({ id: 's2', parent_id: 's1' })],
      [taskRow({ id: 't1', objective_id: 's2' })],
      's1',
    );

    expect(rebuilt?.parentId).toBe('o1');
    expect(rebuilt?.subObjectives.map((objective) => objective.id)).toEqual(['s2']);
    expect(rebuilt?.subObjectives[0].tasks.map((task) => task.id)).toEqual(['t1']);
  });
});

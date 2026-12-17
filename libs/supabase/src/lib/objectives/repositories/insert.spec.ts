import { Objective, Task } from '@org/objective';
import { SupabaseClientDataAccess } from '../../supabase-client';
import { SupabaseObjectiveRepository } from './objective.repository';
import { SupabaseTaskRepository } from './task.repository';

/** Le porteur est là à la vérification, puis l'insertion est refusée avec cette erreur Postgres. */
function refusingInsert(error: { code: string; message: string }) {
  const fetch: typeof globalThis.fetch = async (_input, init) =>
    new Response(JSON.stringify(init?.method === 'POST' ? error : [{ id: 'o1' }]), {
      status: init?.method === 'POST' ? 409 : 200,
      headers: { 'Content-Type': 'application/json' },
    });

  return new SupabaseClientDataAccess(
    { url: 'http://supabase.test', publishableKey: 'publishable', secretKey: 'secret' },
    { fetch },
  );
}

const stage = new Objective('s1', 'Étape');
stage.setParentId('o1');

describe.each([
  [
    'objectives',
    'objectives_parent_id_fkey',
    (access: SupabaseClientDataAccess) => new SupabaseObjectiveRepository(access).insert(stage, 'alice'),
  ],
  [
    'tasks',
    'tasks_objective_id_fkey',
    (access: SupabaseClientDataAccess) =>
      new SupabaseTaskRepository(access).insert(new Task('t1', 'Pas', 1, 1), 'o1', 'alice'),
  ],
])('insertion dans %s', (table, constraint, insert) => {
  it('répond « introuvable » quand le porteur a été effacé entre-temps', async () => {
    const access = refusingInsert({
      code: '23503',
      message: `insert or update on table "${table}" violates foreign key constraint "${constraint}"`,
    });

    await expect(insert(access)).rejects.toMatchObject({ code: 'OBJECTIVE_NOT_FOUND' });
  });

  it('signale FAIL_TO_SAVE_OBJECTIVE pour tout autre refus, dont une autre clé étrangère', async () => {
    const access = refusingInsert({
      code: '23503',
      message: `violates foreign key constraint "${table}_user_id_fkey"`,
    });

    await expect(insert(access)).rejects.toMatchObject({ code: 'FAIL_TO_SAVE_OBJECTIVE' });
  });
});

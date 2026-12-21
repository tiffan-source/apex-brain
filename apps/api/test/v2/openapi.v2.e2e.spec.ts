import type { TestApp } from '../support/test-app';
import { createTestApp } from '../support/test-app';

describe('v2 — document OpenAPI (e2e)', () => {
  let t: TestApp;

  afterEach(() => t?.close());

  it('publie les commandes v2 et les gestes de la collaboration sous leur nom, le BFF sous son tag, et ne sert plus la v1', async () => {
    t = await createTestApp();
    const document = (await t.http().get('/docs-json')).body;

    const operation = (path: string, method: string) => document.paths[path]?.[method];
    const expected: Array<[string, string, string]> = [
      ['/v2/objectives', 'post', 'createObjective'],
      ['/v2/objectives/{objectiveId}/sub-objectives', 'post', 'addSubObjective'],
      ['/v2/objectives/{objectiveId}/tasks', 'post', 'addTaskToObjective'],
      ['/v2/objectives/{objectiveId}/rename', 'patch', 'renameObjective'],
      ['/v2/objectives/{objectiveId}/clarify', 'patch', 'clarifyObjective'],
      ['/v2/objectives/{objectiveId}/set-deadline', 'patch', 'setObjectiveDeadline'],
      ['/v2/objectives/{objectiveId}/remove-deadline', 'patch', 'removeObjectiveDeadline'],
      ['/v2/objectives/{objectiveId}', 'delete', 'deleteObjective'],
      ['/v2/tasks/{taskId}/rename', 'patch', 'renameTask'],
      ['/v2/tasks/{taskId}/reprioritize', 'patch', 'reprioritizeTask'],
      ['/v2/tasks/{taskId}/move', 'patch', 'moveTask'],
      ['/v2/tasks/{taskId}/complete', 'patch', 'completeTask'],
      ['/v2/tasks/{taskId}/reopen', 'patch', 'reopenTask'],
      ['/v2/tasks/{taskId}', 'delete', 'deleteTask'],
      ['/v2/tasks/today-focus', 'get', 'whatIsTodayFocus'],
      ['/v2/bff/objective-tree', 'get', 'getObjectiveTree'],
      // La collaboration : sept gestes et trois lectures (ADR 0012).
      ['/v2/objectives/{objectiveId}/invitations', 'post', 'inviteCollaborator'],
      ['/v2/objectives/{objectiveId}/invitations/{invitationId}', 'delete', 'cancelInvitation'],
      [
        '/v2/objectives/{objectiveId}/collaborators/{collaboratorId}/change-right',
        'patch',
        'changeCollaboratorRight',
      ],
      ['/v2/objectives/{objectiveId}/collaborators/{collaboratorId}', 'delete', 'removeCollaborator'],
      ['/v2/objectives/{objectiveId}/leave', 'post', 'leaveObjective'],
      ['/v2/invitations/{invitationId}/accept', 'post', 'acceptInvitation'],
      ['/v2/invitations/{invitationId}/decline', 'post', 'declineInvitation'],
      ['/v2/bff/shared-objective-tree', 'get', 'getSharedObjectiveTree'],
      ['/v2/bff/objectives/{objectiveId}/participants', 'get', 'getObjectiveParticipants'],
      ['/v2/bff/invitations', 'get', 'getInvitations'],
    ];
    for (const [path, method, operationId] of expected) {
      expect(operation(path, method)?.operationId, `${method.toUpperCase()} ${path}`).toBe(operationId);
      expect(operation(path, method)?.deprecated).toBeFalsy();
    }

    expect(operation('/v2/bff/objective-tree', 'get').tags).toEqual(['bff']);
    expect(document.components.schemas).toHaveProperty('ObjectiveTreeNode');

    // Les lectures de la collaboration sont du BFF, ses gestes ont leur tag ; l'arbre partagé a son
    // propre type de nœud.
    for (const path of [
      '/v2/bff/shared-objective-tree',
      '/v2/bff/objectives/{objectiveId}/participants',
      '/v2/bff/invitations',
    ]) {
      expect(operation(path, 'get').tags, path).toEqual(['bff']);
    }
    expect(operation('/v2/objectives/{objectiveId}/invitations', 'post').tags).toEqual(['collaboration']);
    expect(operation('/v2/invitations/{invitationId}/accept', 'post').tags).toEqual(['collaboration']);
    expect(document.components.schemas).toHaveProperty('SharedObjectiveTreeNode');
    expect(document.components.schemas).toHaveProperty('SharedObjective');

    // Les refus faits à un collaborateur sont au contrat, sur les routes qui visent un arbre.
    const forbidden = (path: string, method: string) => operation(path, method).responses['403']?.description;
    expect(forbidden('/v2/objectives/{objectiveId}/rename', 'patch')).toBe('WRITE_RIGHT_REQUIRED');
    expect(forbidden('/v2/tasks/{taskId}/complete', 'patch')).toBe('WRITE_RIGHT_REQUIRED');
    expect(forbidden('/v2/objectives/{objectiveId}', 'delete')).toBe('OWNER_ONLY');
    expect(forbidden('/v2/tasks/{taskId}', 'delete')).toBe('OWNER_ONLY');
    expect(forbidden('/v2/objectives/{objectiveId}/invitations', 'post')).toBe('FORBIDDEN, OWNER_ONLY');
    // Inviter déclenche un workflow : la route prend la demande (202) et rend son id. Ce que le workflow
    // en décide (invitée, refusée, en panne) n'est pas une réponse de la route.
    const invite = operation('/v2/objectives/{objectiveId}/invitations', 'post');
    expect(Object.keys(invite.responses).sort()).toEqual(['202', '400', '403']);
    expect(invite.responses['202'].content['application/json'].schema.properties).toEqual({
      requestId: expect.objectContaining({ type: 'string' }),
    });
    // Rien à déclarer là où l'arbre d'un autre n'est pas visé.
    expect(operation('/v2/objectives', 'post').responses['403']).toBeUndefined();
    expect(operation('/v2/bff/objective-tree', 'get').responses['403']).toBeUndefined();

    // L'ancien vocabulaire n'existe plus en v2.
    expect(document.paths).not.toHaveProperty('/v2/tasks/{taskId}/done');
    expect(operation('/v2/objectives', 'get')).toBeUndefined();
    expect(operation('/v2/objectives/{objectiveId}', 'patch')).toBeUndefined();
    expect(operation('/v2/tasks/{taskId}', 'patch')).toBeUndefined();

    // La v1 est retirée : plus aucune route sous /v1, authentification et assistant compris.
    expect(Object.keys(document.paths).filter((path) => path.startsWith('/v1/'))).toEqual([]);
    for (const path of [
      '/auth/login',
      '/auth/me',
      '/objectives/{objectiveId}/conversation',
      '/objectives/{objectiveId}/assistant/messages',
    ]) {
      expect(document.paths).toHaveProperty(`/v2${path}`);
    }

    const operationIds = Object.values(document.paths).flatMap((methods) =>
      Object.values(methods as Record<string, { operationId: string }>).map((op) => op.operationId),
    );
    expect(new Set(operationIds).size).toBe(operationIds.length);
  });
});

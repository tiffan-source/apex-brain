import type { InvitationContext } from '@org/collaboration-invitation';
import type { StoredWorkflowState } from '@org/workflow-runtime';
import type { DocumentStore } from '../workflow/firebase-workflow-state.store';
import { FirebaseInvitationStateStore } from './firebase-invitation-state.store';

/** Une Firestore en mémoire qui, comme la vraie, refuse `undefined` et les tableaux imbriqués. */
class FakeFirestore implements DocumentStore {
  readonly documents = new Map<string, Record<string, unknown>>();

  collection(name: string) {
    return {
      doc: (id: string) => ({
        set: async (data: Record<string, unknown>) => {
          if (containsUndefined(data)) throw new Error('Cannot use "undefined" as a Firestore value');
          if (containsNestedArray(data)) throw new Error('Nested arrays are not supported');
          this.documents.set(`${name}/${id}`, structuredClone(data));
        },
        get: async () => {
          const data = this.documents.get(`${name}/${id}`);
          return { exists: data !== undefined, data: () => (data ? structuredClone(data) : undefined) };
        },
        delete: async () => this.documents.delete(`${name}/${id}`),
      }),
    };
  }
}

function containsUndefined(value: unknown): boolean {
  if (value === undefined) return true;
  if (value && typeof value === 'object') return Object.values(value).some(containsUndefined);
  return false;
}

function containsNestedArray(value: unknown, insideArray = false): boolean {
  if (Array.isArray(value)) return insideArray || value.some((item) => containsNestedArray(item, true));
  if (value && typeof value === 'object')
    return Object.values(value).some((item) => containsNestedArray(item, false));
  return false;
}

const context = (overrides: Partial<InvitationContext> = {}): InvitationContext => ({
  objectiveId: 'o1',
  ownerId: 'alice',
  invitedBy: { name: 'Alice Martin', email: 'alice@apex.test' },
  inviteeEmail: 'nouveau@apex.test',
  right: 'read',
  objectiveTitle: 'Courir un marathon',
  writtenEmail: { subject: 'Alice vous invite', text: 'Bonjour', html: '<p>Bonjour</p>' },
  invitation: null,
  failure: null,
  ...overrides,
});

/** L'état d'une invitation en cours, tel que le runtime le remet : son e-mail est en train de partir. */
const sending = (): StoredWorkflowState<InvitationContext> => {
  const invitation = {
    id: 'invitation-1',
    objectiveId: 'o1',
    email: 'nouveau@apex.test',
    right: 'read' as const,
    createdAt: '2026-12-21T10:00:00.000Z',
  };

  return {
    id: 'request-1',
    value: 'SendingEmail',
    context: context({ invitation }),
    persistedSnapshot: {
      status: 'active',
      value: 'SendingEmail',
      historyValue: {},
      context: context({ invitation }),
      // Ce qu'un snapshot XState peut contenir et que Firestore refuserait à plat.
      children: { emailSender: { snapshot: { status: 'active', input: [['to', 'nouveau@apex.test']] } } },
    },
    updatedAt: '2026-12-21T10:00:01.000Z',
  };
};

/** L'état final d'une invitation refusée : l'adresse était déjà invitée. */
const refused = (): StoredWorkflowState<InvitationContext> => {
  const failure = { code: 'ALREADY_INVITED', step: 'CheckingInvitee', message: 'Already invited' };

  return {
    id: 'request-2',
    value: 'NotInvited',
    context: context({ writtenEmail: null, failure }),
    persistedSnapshot: {
      status: 'done',
      value: 'NotInvited',
      historyValue: {},
      context: context({ writtenEmail: null, failure }),
      children: {},
    },
    updatedAt: '2026-12-21T10:00:02.000Z',
  };
};

describe('FirebaseInvitationStateStore', () => {
  it("enregistre et relit l'état d'une invitation en cours, dans sa collection à elle", async () => {
    const firestore = new FakeFirestore();
    const store = new FirebaseInvitationStateStore({ db: firestore });

    await store.save(sending());

    await expect(store.findById('request-1')).resolves.toEqual(sending());
    // À part des états de l'assistant (`workflow-states`), un document par demande.
    expect([...firestore.documents.keys()]).toEqual(['collaboration-invitation-states/request-1']);
    expect(firestore.documents.get('collaboration-invitation-states/request-1')).toMatchObject({
      schemaVersion: 1,
      value: 'SendingEmail',
      objectiveId: 'o1',
      ownerId: 'alice',
      failureCode: null,
      updatedAt: '2026-12-21T10:00:01.000Z',
    });
  });

  it("garde l'état final d'une invitation, tel que le runtime le reconnaît, avec son issue lisible à plat", async () => {
    const firestore = new FakeFirestore();
    const store = new FirebaseInvitationStateStore({ db: firestore });

    await store.save(refused());

    // Le snapshot revient avec son statut `done` : c'est lui qui dit au runtime de ne rien restaurer.
    await expect(store.findById('request-2')).resolves.toEqual(refused());
    expect(firestore.documents.get('collaboration-invitation-states/request-2')).toMatchObject({
      value: 'NotInvited',
      failureCode: 'ALREADY_INVITED',
    });
  });

  it("remplace l'état d'une demande à chaque sauvegarde : il n'en reste que le dernier", async () => {
    const firestore = new FakeFirestore();
    const store = new FirebaseInvitationStateStore({ db: firestore });
    await store.save(sending());

    await store.save({ ...refused(), id: 'request-1' });

    expect(firestore.documents.size).toBe(1);
    await expect(store.findById('request-1')).resolves.toMatchObject({
      value: 'NotInvited',
      persistedSnapshot: { status: 'done' },
    });
  });

  it("supprime l'état d'une demande, et accepte une demande qui n'en a pas", async () => {
    const firestore = new FakeFirestore();
    const store = new FirebaseInvitationStateStore({ db: firestore });
    await store.save(refused());

    await store.delete('request-2');

    await expect(store.findById('request-2')).resolves.toBeNull();
    await expect(store.delete('inconnue')).resolves.toBeUndefined();
  });

  it('rend null pour une demande inconnue', async () => {
    await expect(
      new FirebaseInvitationStateStore({ db: new FakeFirestore() }).findById('inconnue'),
    ).resolves.toBeNull();
  });
});

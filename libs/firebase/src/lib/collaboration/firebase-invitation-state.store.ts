import type { InvitationContext } from '@org/collaboration-invitation';
import type { StoredWorkflowState, WorkflowStateStore } from '@org/workflow-runtime';
import type { DocumentStore } from '../workflow/firebase-workflow-state.store';

const COLLECTION = 'collaboration-invitation-states';

/**
 * Le document tel qu'il est stocké. Ce qui se lit dans la console est à plat (où en est la demande, de
 * qui, sur quel objectif, pourquoi elle n'a pas abouti) ; le contexte et le snapshot sont en JSON, à
 * l'abri des limites de Firestore.
 */
type InvitationStateDocument = {
  schemaVersion: 1;
  /** L'étape en cours, ou l'issue d'une invitation terminée : `Invited`, `NotInvited`. */
  value: unknown;
  objectiveId: string;
  ownerId: string;
  /** Le code du refus ou de la panne qui a arrêté l'invitation ; `null` sinon. */
  failureCode: string | null;
  contextJson: string;
  snapshotJson: string | null;
  updatedAt: string;
};

/**
 * Le stockage des états du workflow d'invitation dans Firestore, pour le runtime des workflows : la
 * collection `collaboration-invitation-states`, un document par demande d'invitation, sous son id.
 *
 * L'état d'une invitation terminée y reste : c'est la trace de la demande et de son issue. Rien ne purge
 * ces documents, qui portent l'adresse invitée et l'e-mail rédigé.
 */
export class FirebaseInvitationStateStore implements WorkflowStateStore<InvitationContext> {
  constructor(private readonly firebase: { db: DocumentStore }) {}

  async save(state: StoredWorkflowState<InvitationContext>): Promise<void> {
    const document: InvitationStateDocument = {
      schemaVersion: 1,
      value: state.value,
      objectiveId: state.context.objectiveId,
      ownerId: state.context.ownerId,
      failureCode: state.context.failure?.code ?? null,
      contextJson: JSON.stringify(state.context),
      snapshotJson: state.persistedSnapshot === undefined ? null : JSON.stringify(state.persistedSnapshot),
      updatedAt: state.updatedAt ?? new Date().toISOString(),
    };

    await this.firebase.db.collection(COLLECTION).doc(state.id).set(document);
  }

  async delete(id: string): Promise<void> {
    await this.firebase.db.collection(COLLECTION).doc(id).delete();
  }

  async findById(id: string): Promise<StoredWorkflowState<InvitationContext> | null> {
    const snapshot = await this.firebase.db.collection(COLLECTION).doc(id).get();
    const document = (snapshot.exists ? snapshot.data() : undefined) as InvitationStateDocument | undefined;

    if (!document) {
      return null;
    }

    return {
      id,
      value: document.value,
      context: JSON.parse(document.contextJson) as InvitationContext,
      persistedSnapshot: document.snapshotJson ? JSON.parse(document.snapshotJson) : undefined,
      updatedAt: document.updatedAt,
    };
  }
}

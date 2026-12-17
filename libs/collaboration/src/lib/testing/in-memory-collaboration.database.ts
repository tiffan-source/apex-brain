import { buildSharedObjectiveTree } from '../bff/build-shared-objective-tree';
import {
  GetInvitationsInput,
  GetInvitationsOutput,
  GetInvitationsQuery,
  ReceivedInvitation,
} from '../bff/get-invitations.query';
import {
  GetParticipantsInput,
  GetParticipantsOutput,
  GetParticipantsQuery,
  ParticipantCollaborator,
} from '../bff/get-participants.query';
import {
  GetSharedObjectiveTreeInput,
  GetSharedObjectiveTreeOutput,
  GetSharedObjectiveTreeQuery,
  SharedObjectiveShare,
} from '../bff/get-shared-objective-tree.query';
import { AlreadyInvitedError } from '../errors/already-invited.error';
import { ObjectiveNotFoundError } from '../errors/objective-not-found.error';
import { InMemoryInvitationMailer } from '../memory/in-memory-invitation-mailer';
import { Collaboration } from '../models/collaboration';
import { normalizeEmail } from '../models/email-address';
import { Invitation } from '../models/invitation';
import { CollaborationRight } from '../models/right';
import { CollaborationRepository, Invitee, NewInvitation } from '../protocols/collaboration.repository';
import { PeopleDirectory, Person } from '../protocols/people-directory';
import { TreeElementKind, TreeLocation, TreeLocator } from '../protocols/tree-locator';

/** Un objectif ou une étape, tel que la base le tient : ce que la collaboration en lit. */
export type TreeObjectiveRow = {
  id: string;
  ownerId: string;
  title: string;
  description: string | null;
  why: string | null;
  dueDate: Date | null;
  done: boolean;
  parentId: string | null;
  createdAt: number;
};

/** Un pas, tel que la base le tient : ce que la collaboration en lit. */
export type TreeTaskRow = {
  id: string;
  title: string;
  importance: number;
  urgency: number;
  done: boolean;
  objectiveId: string;
  createdAt: number;
};

/**
 * Les tables des objectifs et des pas. Deux bibliothèques les lisent, chacune par son adaptateur :
 * dans l'application de test, ce sont celles de la doublure du domaine objectif, que cette
 * bibliothèque n'importe pas.
 */
export type ObjectiveTables = {
  readonly objectives: ReadonlyMap<string, TreeObjectiveRow>;
  readonly tasks: ReadonlyMap<string, TreeTaskRow>;
};

/** Un compte, tel que le fournisseur d'identité le tient. */
export type AccountRow = {
  id: string;
  email: string;
  displayName?: string;
  /** L'adresse est confirmée. */
  confirmed: boolean;
};

/** Les comptes : dans l'application de test, ceux de la doublure du fournisseur d'identité. */
export type AccountsTable = ReadonlyMap<string, AccountRow>;

const byCreation = (a: { createdAt: number; id: string }, b: { createdAt: number; id: string }) =>
  a.createdAt - b.createdAt || a.id.localeCompare(b.id);

/**
 * Les invitations et les collaborations en mémoire, avec les règles de la base : une invitation
 * par objectif et par adresse, une collaboration par objectif et par personne, la cascade à
 * l'effacement d'un objectif.
 */
export class InMemoryCollaborationDatabase {
  readonly invitations = new Map<string, Invitation>();
  private readonly collaborations: Collaboration[] = [];

  private clock = Date.UTC(2026, 11, 1, 9, 0, 0);

  constructor(readonly tables: ObjectiveTables) {}

  /** Une horloge qui avance d'une seconde à chaque écriture : l'ordre est stable. */
  now(): Date {
    this.clock += 1000;
    return new Date(this.clock);
  }

  /** Les invitations en attente d'un objectif, par date. */
  invitationsOf(objectiveId: string): Invitation[] {
    return this.allInvitations().filter((row) => row.objectiveId === objectiveId);
  }

  /** Toutes les invitations en attente, par date. */
  allInvitations(): Invitation[] {
    return [...this.invitations.values()].sort(
      (a, b) => a.createdAt.getTime() - b.createdAt.getTime() || a.id.localeCompare(b.id),
    );
  }

  /** Les collaborations d'un objectif, par date d'acceptation. */
  collaborationsOf(objectiveId: string): Collaboration[] {
    return this.allCollaborations().filter((row) => row.objectiveId === objectiveId);
  }

  /** Toutes les collaborations, par date d'acceptation. */
  allCollaborations(): Collaboration[] {
    return [...this.collaborations].sort(
      (a, b) =>
        a.createdAt.getTime() - b.createdAt.getTime() || a.collaboratorId.localeCompare(b.collaboratorId),
    );
  }

  findCollaboration(objectiveId: string, collaboratorId: string): Collaboration | undefined {
    return this.collaborations.find(
      (row) => row.objectiveId === objectiveId && row.collaboratorId === collaboratorId,
    );
  }

  /** Une seule collaboration par objectif et par personne : la nouvelle remplace l'ancienne. */
  putCollaboration(collaboration: Collaboration): void {
    this.removeCollaboration(collaboration.objectiveId, collaboration.collaboratorId);
    this.collaborations.push(collaboration);
  }

  removeCollaboration(objectiveId: string, collaboratorId: string): boolean {
    const index = this.collaborations.findIndex(
      (row) => row.objectiveId === objectiveId && row.collaboratorId === collaboratorId,
    );
    if (index === -1) return false;

    this.collaborations.splice(index, 1);
    return true;
  }

  /** Comme `ON DELETE CASCADE` : les invitations et les collaborations d'un objectif effacé le suivent. */
  deleteObjective(objectiveId: string): void {
    for (const invitation of this.invitationsOf(objectiveId)) this.invitations.delete(invitation.id);
    for (const collaboration of this.collaborationsOf(objectiveId)) {
      this.removeCollaboration(objectiveId, collaboration.collaboratorId);
    }
  }

  /** L'objectif, s'il est à cette personne : le filtre des chemins du propriétaire. */
  ownedObjective(objectiveId: string, ownerId: string): TreeObjectiveRow | undefined {
    const objective = this.tables.objectives.get(objectiveId);
    return objective?.ownerId === ownerId ? objective : undefined;
  }
}

/** Ce qu'une lecture rend n'est pas la ligne en base : la changer ne change pas la base. */
function copyOf(collaboration: Collaboration): Collaboration {
  return new Collaboration(
    collaboration.objectiveId,
    collaboration.collaboratorId,
    collaboration.right,
    collaboration.createdAt,
  );
}

/** Comme l'adaptateur Supabase : chaque chemin filtre sur une personne. */
export class InMemoryCollaborationRepository extends CollaborationRepository {
  constructor(private readonly db: InMemoryCollaborationDatabase) {
    super();
  }

  async insertInvitation(invitation: NewInvitation, ownerId: string): Promise<Invitation> {
    const objective = this.db.ownedObjective(invitation.objectiveId, ownerId);
    if (!objective) throw new ObjectiveNotFoundError(invitation.objectiveId);

    // Comme les contraintes de la base : un objectif principal, une adresse en minuscules, un id libre.
    if (objective.parentId) {
      throw new Error(`Objective ${objective.id} is a stage: an invitation targets a main objective`);
    }
    if (invitation.email !== normalizeEmail(invitation.email)) {
      throw new Error(`Invitation e-mail "${invitation.email}" is not normalized`);
    }
    if (this.db.invitations.has(invitation.id)) {
      throw new Error(`Invitation ${invitation.id} already exists`);
    }
    if (this.db.invitationsOf(invitation.objectiveId).some((row) => row.email === invitation.email)) {
      throw new AlreadyInvitedError(invitation.objectiveId);
    }

    const saved = new Invitation(
      invitation.id,
      invitation.objectiveId,
      invitation.email,
      invitation.right,
      this.db.now(),
    );
    this.db.invitations.set(saved.id, saved);
    return saved;
  }

  async findInvitationByEmail(
    objectiveId: string,
    email: string,
    ownerId: string,
  ): Promise<Invitation | null> {
    if (!this.db.ownedObjective(objectiveId, ownerId)) return null;

    return this.db.invitationsOf(objectiveId).find((row) => row.isSentTo(email)) ?? null;
  }

  async deleteInvitation(invitationId: string, objectiveId: string, ownerId: string): Promise<boolean> {
    if (!this.db.ownedObjective(objectiveId, ownerId)) return false;
    if (this.db.invitations.get(invitationId)?.objectiveId !== objectiveId) return false;

    return this.db.invitations.delete(invitationId);
  }

  async updateRight(
    objectiveId: string,
    collaboratorId: string,
    right: CollaborationRight,
    ownerId: string,
  ): Promise<Collaboration | null> {
    if (!this.db.ownedObjective(objectiveId, ownerId)) return null;

    const collaboration = this.db.findCollaboration(objectiveId, collaboratorId);
    if (!collaboration) return null;

    collaboration.changeRight(right);
    return copyOf(collaboration);
  }

  async deleteCollaboration(objectiveId: string, collaboratorId: string, ownerId: string): Promise<boolean> {
    if (!this.db.ownedObjective(objectiveId, ownerId)) return false;

    return this.db.removeCollaboration(objectiveId, collaboratorId);
  }

  async acceptInvitation(invitationId: string, invitee: Invitee): Promise<Collaboration | null> {
    const invitation = this.db.invitations.get(invitationId);
    if (!invitation?.isSentTo(invitee.email)) return null;

    this.db.invitations.delete(invitationId);
    // Comme `on conflict do update` en base : une personne déjà collaboratrice garde sa date d'entrée
    // et prend le droit proposé.
    const existing = this.db.findCollaboration(invitation.objectiveId, invitee.id);
    const collaboration = invitation.accept(invitee.id, existing?.createdAt ?? this.db.now());
    this.db.putCollaboration(collaboration);
    return copyOf(collaboration);
  }

  async deleteInvitationSentTo(invitationId: string, email: string): Promise<boolean> {
    if (!this.db.invitations.get(invitationId)?.isSentTo(email)) return false;

    return this.db.invitations.delete(invitationId);
  }

  async findCollaboration(objectiveId: string, collaboratorId: string): Promise<Collaboration | null> {
    const collaboration = this.db.findCollaboration(objectiveId, collaboratorId);
    return collaboration ? copyOf(collaboration) : null;
  }

  async deleteOwnCollaboration(objectiveId: string, collaboratorId: string): Promise<boolean> {
    return this.db.removeCollaboration(objectiveId, collaboratorId);
  }
}

/** Comme l'adaptateur Supabase : remonter de l'élément à l'objectif principal de son arbre. */
export class InMemoryTreeLocator extends TreeLocator {
  constructor(private readonly tables: ObjectiveTables) {
    super();
  }

  async locate(elementId: string): Promise<TreeLocation | null> {
    const task = this.tables.tasks.get(elementId);
    let row = this.tables.objectives.get(task ? task.objectiveId : elementId);
    if (!row) return null;

    const kind: TreeElementKind = task ? 'step' : row.parentId ? 'stage' : 'main-objective';
    while (row.parentId) {
      row = this.tables.objectives.get(row.parentId);
      if (!row) return null;
    }

    return { kind, mainObjectiveId: row.id, mainObjectiveTitle: row.title, ownerId: row.ownerId };
  }
}

/** Comme l'adaptateur Supabase : le nom affiché vaut l'adresse quand la personne n'en a pas donné. */
export class InMemoryPeopleDirectory extends PeopleDirectory {
  constructor(private readonly accounts: AccountsTable) {
    super();
  }

  async findById(personId: string): Promise<Person | null> {
    for (const account of this.accounts.values()) {
      if (account.id === personId) return toPerson(account);
    }
    return null;
  }

  async findConfirmedByEmail(email: string): Promise<Person | null> {
    const wanted = normalizeEmail(email);
    for (const account of this.accounts.values()) {
      if (account.confirmed && normalizeEmail(account.email) === wanted) return toPerson(account);
    }
    return null;
  }
}

function toPerson(account: AccountRow): Person {
  return {
    id: account.id,
    name: account.displayName ?? account.email,
    email: account.email,
    emailConfirmed: account.confirmed,
  };
}

/** Comme l'adaptateur Supabase du BFF : seuls les arbres où la personne est collaboratrice. */
export class InMemoryGetSharedObjectiveTreeQuery extends GetSharedObjectiveTreeQuery {
  constructor(
    private readonly db: InMemoryCollaborationDatabase,
    private readonly people: PeopleDirectory,
  ) {
    super();
  }

  async execute(input: GetSharedObjectiveTreeInput): Promise<GetSharedObjectiveTreeOutput> {
    const { objectives, tasks } = this.db.tables;

    const shares = new Map<string, SharedObjectiveShare>();
    for (const collaboration of this.db.allCollaborations()) {
      if (collaboration.collaboratorId !== input.collaboratorId) continue;

      const main = objectives.get(collaboration.objectiveId);
      const owner = main && (await this.people.findById(main.ownerId));
      if (owner) {
        shares.set(main.id, { right: collaboration.right, owner: { name: owner.name, email: owner.email } });
      }
    }

    const shared = collectSubtrees(new Set(shares.keys()), [...objectives.values()]);

    return buildSharedObjectiveTree(
      [...objectives.values()]
        .filter((row) => shared.has(row.id))
        .sort(byCreation)
        .map((row) => ({
          id: row.id,
          title: row.title,
          description: row.description ?? '',
          why: row.why ?? '',
          dueDate: row.dueDate,
          done: row.done,
          parentId: row.parentId,
        })),
      [...tasks.values()]
        .filter((row) => shared.has(row.objectiveId))
        .sort(byCreation)
        .map((row) => ({
          id: row.id,
          title: row.title,
          importance: row.importance,
          urgency: row.urgency,
          done: row.done,
          objectiveId: row.objectiveId,
        })),
      shares,
    );
  }
}

/** Comme l'adaptateur Supabase du BFF : filtré sur le propriétaire, les invitations pour lui seul. */
export class InMemoryGetParticipantsQuery extends GetParticipantsQuery {
  constructor(
    private readonly db: InMemoryCollaborationDatabase,
    private readonly people: PeopleDirectory,
  ) {
    super();
  }

  async execute(input: GetParticipantsInput): Promise<GetParticipantsOutput | null> {
    const objective = this.db.ownedObjective(input.objectiveId, input.ownerId);
    if (!objective || objective.parentId) return null;

    const owner = await this.people.findById(input.ownerId);
    if (!owner) return null;

    const collaborators: ParticipantCollaborator[] = [];
    for (const collaboration of this.db.collaborationsOf(objective.id)) {
      const person = await this.people.findById(collaboration.collaboratorId);
      if (person) {
        collaborators.push({
          id: person.id,
          name: person.name,
          email: person.email,
          right: collaboration.right,
        });
      }
    }

    return {
      owner: { id: owner.id, name: owner.name, email: owner.email },
      collaborators,
      pendingInvitations:
        input.readerId === input.ownerId
          ? this.db
              .invitationsOf(objective.id)
              .map(({ id, email, right, createdAt }) => ({ id, email, right, createdAt }))
          : [],
    };
  }
}

/** Comme l'adaptateur Supabase du BFF : filtré sur l'adresse confirmée de la personne. */
export class InMemoryGetInvitationsQuery extends GetInvitationsQuery {
  constructor(
    private readonly db: InMemoryCollaborationDatabase,
    private readonly people: PeopleDirectory,
  ) {
    super();
  }

  async execute(input: GetInvitationsInput): Promise<GetInvitationsOutput> {
    const invitee = await this.people.findById(input.inviteeId);
    if (!invitee?.emailConfirmed) return { invitations: [] };

    const email = normalizeEmail(invitee.email);
    const invitations: ReceivedInvitation[] = [];
    for (const invitation of this.db.allInvitations()) {
      if (invitation.email !== email) continue;

      const objective = this.db.tables.objectives.get(invitation.objectiveId);
      const owner = objective && (await this.people.findById(objective.ownerId));
      if (owner) {
        invitations.push({
          id: invitation.id,
          objectiveTitle: objective.title,
          right: invitation.right,
          invitedBy: { name: owner.name, email: owner.email },
          createdAt: invitation.createdAt,
        });
      }
    }

    return { invitations };
  }
}

/** Les ids des objectifs principaux donnés et de toutes leurs étapes, à tous les niveaux. */
function collectSubtrees(rootIds: Set<string>, rows: TreeObjectiveRow[]): Set<string> {
  const subtree = new Set(rootIds);
  let grew = true;
  while (grew) {
    grew = false;
    for (const row of rows) {
      if (row.parentId && subtree.has(row.parentId) && !subtree.has(row.id)) {
        subtree.add(row.id);
        grew = true;
      }
    }
  }
  return subtree;
}

/**
 * Tout le nécessaire pour un test : la base de la collaboration et les adaptateurs qui la
 * partagent. Les tables des objectifs et les comptes sont ceux qu'on lui donne.
 */
export function createInMemoryCollaborationInfrastructure(sources: {
  tables: ObjectiveTables;
  accounts: AccountsTable;
}) {
  const db = new InMemoryCollaborationDatabase(sources.tables);
  const peopleDirectory = new InMemoryPeopleDirectory(sources.accounts);

  return {
    db,
    repository: new InMemoryCollaborationRepository(db),
    treeLocator: new InMemoryTreeLocator(sources.tables),
    peopleDirectory,
    mailer: new InMemoryInvitationMailer(),
    getSharedObjectiveTreeQuery: new InMemoryGetSharedObjectiveTreeQuery(db, peopleDirectory),
    getParticipantsQuery: new InMemoryGetParticipantsQuery(db, peopleDirectory),
    getInvitationsQuery: new InMemoryGetInvitationsQuery(db, peopleDirectory),
  };
}

import { AlreadyInvitedError, CollaborationRight, ObjectiveNotFoundError } from '@org/collaboration';
import { Objective, Task } from '@org/objective';
import { SupabaseGetInvitationsQuery } from '../lib/collaboration/bff/get-invitations.query';
import { SupabaseGetParticipantsQuery } from '../lib/collaboration/bff/get-participants.query';
import { SupabaseGetSharedObjectiveTreeQuery } from '../lib/collaboration/bff/get-shared-objective-tree.query';
import { SupabaseCollaborationRepository } from '../lib/collaboration/collaboration.repository';
import { SupabasePeopleDirectory } from '../lib/collaboration/people';
import { SupabaseTreeLocator } from '../lib/collaboration/tree-locator';
import { SupabaseGetObjectiveTreeQuery } from '../lib/objectives/bff/get-objective-tree.query';
import { SupabaseObjectiveRepository } from '../lib/objectives/repositories/objective.repository';
import { SupabaseTaskRepository } from '../lib/objectives/repositories/task.repository';
import {
  createIntegrationAccess,
  createTestUser,
  integrationEnabled,
  signedInDataClient,
  testId,
} from './supabase-test-environment';

type TestPerson = { id: string; email: string; password: string };

describe.skipIf(!integrationEnabled)('Supabase — collaboration sur un objectif (intégration)', () => {
  let alice: TestPerson;
  let bob: TestPerson;
  let mallory: TestPerson;
  let objectives: SupabaseObjectiveRepository;
  let tasks: SupabaseTaskRepository;
  let ownTree: SupabaseGetObjectiveTreeQuery;
  let repository: SupabaseCollaborationRepository;
  let trees: SupabaseTreeLocator;
  let people: SupabasePeopleDirectory;
  let sharedTree: SupabaseGetSharedObjectiveTreeQuery;
  let participants: SupabaseGetParticipantsQuery;
  let invitations: SupabaseGetInvitationsQuery;

  beforeAll(async () => {
    const access = createIntegrationAccess();
    objectives = new SupabaseObjectiveRepository(access);
    tasks = new SupabaseTaskRepository(access);
    ownTree = new SupabaseGetObjectiveTreeQuery(access);
    repository = new SupabaseCollaborationRepository(access);
    trees = new SupabaseTreeLocator(access);
    people = new SupabasePeopleDirectory(access);
    sharedTree = new SupabaseGetSharedObjectiveTreeQuery(access);
    participants = new SupabaseGetParticipantsQuery(access);
    invitations = new SupabaseGetInvitationsQuery(access);

    alice = await createTestUser('alice', { displayName: 'Alice Martin' });
    bob = await createTestUser('bob');
    mallory = await createTestUser('mallory');
  });

  async function mainObjective(owner: TestPerson, title = 'Courir un marathon') {
    return objectives.insert(new Objective(testId('o'), title), owner.id);
  }

  async function stageUnder(parentId: string, owner: TestPerson, title = 'Préparer le corps') {
    const stage = new Objective(testId('s'), title);
    stage.setParentId(parentId);
    return objectives.insert(stage, owner.id);
  }

  async function stepOn(holderId: string, owner: TestPerson, title = 'Courir 5 km') {
    return tasks.insert(new Task(testId('t'), title, 4, 2), holderId, owner.id);
  }

  /** Inviter une adresse, comme le fait le cas d'usage : l'adresse est déjà en minuscules. */
  async function invite(
    objectiveId: string,
    owner: TestPerson,
    email: string,
    right: CollaborationRight = 'read',
  ) {
    return repository.insertInvitation({ id: testId('i'), objectiveId, email, right }, owner.id);
  }

  /** Inviter puis faire accepter : la personne devient collaboratrice. */
  async function share(objectiveId: string, owner: TestPerson, guest: TestPerson, right: CollaborationRight) {
    const invitation = await invite(objectiveId, owner, guest.email, right);
    const collaboration = await repository.acceptInvitation(invitation.id, {
      id: guest.id,
      email: guest.email,
    });
    expect(collaboration).toMatchObject({ objectiveId, collaboratorId: guest.id, right });
  }

  describe("l'invitation", () => {
    it("s'enregistre pour le propriétaire, et lui seul la retrouve", async () => {
      const objective = await mainObjective(alice);

      const invitation = await invite(objective.id, alice, bob.email, 'write');

      expect(invitation).toMatchObject({ objectiveId: objective.id, email: bob.email, right: 'write' });
      expect(invitation.createdAt).toBeInstanceOf(Date);
      await expect(repository.findInvitationByEmail(objective.id, bob.email, alice.id)).resolves.toEqual(
        invitation,
      );
      await expect(repository.findInvitationByEmail(objective.id, bob.email, mallory.id)).resolves.toBeNull();
      await expect(
        repository.findInvitationByEmail(objective.id, mallory.email, alice.id),
      ).resolves.toBeNull();
    });

    it("n'en garde qu'une par objectif et par adresse", async () => {
      const objective = await mainObjective(alice);
      const other = await mainObjective(alice, 'Apprendre le piano');
      const first = await invite(objective.id, alice, bob.email, 'read');

      await expect(invite(objective.id, alice, bob.email, 'write')).rejects.toBeInstanceOf(
        AlreadyInvitedError,
      );

      // La première n'a pas bougé, et la même adresse reste invitable sur un autre objectif.
      await expect(repository.findInvitationByEmail(objective.id, bob.email, alice.id)).resolves.toEqual(
        first,
      );
      await expect(invite(other.id, alice, bob.email, 'write')).resolves.toMatchObject({
        objectiveId: other.id,
        right: 'write',
      });
    });

    it("ne se crée pas sur l'objectif d'une autre personne, ni sur un objectif absent", async () => {
      const objective = await mainObjective(alice);

      await expect(invite(objective.id, mallory, bob.email)).rejects.toBeInstanceOf(ObjectiveNotFoundError);
      await expect(invite(testId('o'), alice, bob.email)).rejects.toBeInstanceOf(ObjectiveNotFoundError);

      await expect(repository.findInvitationByEmail(objective.id, bob.email, alice.id)).resolves.toBeNull();
    });

    it("ne vise qu'un objectif principal, et ne garde qu'une adresse en minuscules : la base le refuse", async () => {
      const objective = await mainObjective(alice);
      const stage = await stageUnder(objective.id, alice);

      await expect(invite(stage.id, alice, bob.email)).rejects.toThrow();
      await expect(invite(objective.id, alice, bob.email.toUpperCase())).rejects.toThrow();
      await expect(invite(objective.id, alice, ` ${bob.email}`)).rejects.toThrow();

      await expect(repository.findInvitationByEmail(stage.id, bob.email, alice.id)).resolves.toBeNull();
      await expect(repository.findInvitationByEmail(objective.id, bob.email, alice.id)).resolves.toBeNull();
      await expect(
        participants.execute({ objectiveId: objective.id, ownerId: alice.id, readerId: alice.id }),
      ).resolves.toMatchObject({ pendingInvitations: [] });
    });

    it("ne s'annule que par le propriétaire de son objectif", async () => {
      const objective = await mainObjective(alice);
      const malloryObjective = await mainObjective(mallory, 'Objectif de Mallory');
      const invitation = await invite(objective.id, alice, bob.email);

      // Une autre personne, au nom de l'objectif d'Alice puis du sien.
      await expect(repository.deleteInvitation(invitation.id, objective.id, mallory.id)).resolves.toBe(false);
      await expect(repository.deleteInvitation(invitation.id, malloryObjective.id, mallory.id)).resolves.toBe(
        false,
      );
      await expect(repository.findInvitationByEmail(objective.id, bob.email, alice.id)).resolves.toEqual(
        invitation,
      );

      await expect(repository.deleteInvitation(invitation.id, objective.id, alice.id)).resolves.toBe(true);
      await expect(repository.deleteInvitation(invitation.id, objective.id, alice.id)).resolves.toBe(false);
      await expect(repository.findInvitationByEmail(objective.id, bob.email, alice.id)).resolves.toBeNull();
    });

    it("ne se refuse que par l'adresse à qui elle est faite", async () => {
      const objective = await mainObjective(alice);
      const invitation = await invite(objective.id, alice, bob.email);

      await expect(repository.deleteInvitationSentTo(invitation.id, mallory.email)).resolves.toBe(false);
      await expect(repository.findInvitationByEmail(objective.id, bob.email, alice.id)).resolves.toEqual(
        invitation,
      );

      await expect(repository.deleteInvitationSentTo(invitation.id, bob.email)).resolves.toBe(true);
      await expect(repository.deleteInvitationSentTo(invitation.id, bob.email)).resolves.toBe(false);
      await expect(repository.findInvitationByEmail(objective.id, bob.email, alice.id)).resolves.toBeNull();
    });
  });

  describe('accepter', () => {
    it("fait de l'invitation une collaboration, pour l'adresse invitée seulement", async () => {
      const objective = await mainObjective(alice);
      const invitation = await invite(objective.id, alice, bob.email, 'write');

      // Une autre adresse confirmée : rien ne se passe.
      await expect(
        repository.acceptInvitation(invitation.id, { id: mallory.id, email: mallory.email }),
      ).resolves.toBeNull();
      await expect(repository.findCollaboration(objective.id, mallory.id)).resolves.toBeNull();
      await expect(repository.findInvitationByEmail(objective.id, bob.email, alice.id)).resolves.toEqual(
        invitation,
      );

      const collaboration = await repository.acceptInvitation(invitation.id, {
        id: bob.id,
        email: bob.email,
      });

      expect(collaboration).toMatchObject({
        objectiveId: objective.id,
        collaboratorId: bob.id,
        right: 'write',
      });
      await expect(repository.findCollaboration(objective.id, bob.id)).resolves.toEqual(collaboration);
      await expect(repository.findInvitationByEmail(objective.id, bob.email, alice.id)).resolves.toBeNull();
      // Une invitation ne s'accepte qu'une fois.
      await expect(
        repository.acceptInvitation(invitation.id, { id: bob.id, email: bob.email }),
      ).resolves.toBeNull();
    });

    it('est une seule opération : deux acceptations en même temps ne font qu’une collaboration', async () => {
      const objective = await mainObjective(alice);
      const invitation = await invite(objective.id, alice, bob.email, 'read');
      const invitee = { id: bob.id, email: bob.email };

      const results = await Promise.all([
        repository.acceptInvitation(invitation.id, invitee),
        repository.acceptInvitation(invitation.id, invitee),
        repository.acceptInvitation(invitation.id, invitee),
      ]);

      expect(results.filter((collaboration) => collaboration !== null)).toHaveLength(1);
      await expect(
        participants.execute({ objectiveId: objective.id, ownerId: alice.id, readerId: alice.id }),
      ).resolves.toMatchObject({
        collaborators: [{ id: bob.id, right: 'read' }],
        pendingInvitations: [],
      });
    });

    it("est une seule opération : si la collaboration ne peut pas naître, l'invitation reste", async () => {
      const objective = await mainObjective(alice);
      const invitation = await invite(objective.id, alice, bob.email);

      // Un compte qui n'existe pas : la base refuse la collaboration, donc toute l'opération.
      await expect(
        repository.acceptInvitation(invitation.id, { id: globalThis.crypto.randomUUID(), email: bob.email }),
      ).rejects.toThrow();

      await expect(repository.findInvitationByEmail(objective.id, bob.email, alice.id)).resolves.toEqual(
        invitation,
      );
    });

    it('ne garde qu’une collaboration par objectif et par personne', async () => {
      const objective = await mainObjective(alice);
      await share(objective.id, alice, bob, 'read');

      // Le cas d'usage refuse de réinviter un collaborateur ; la base, elle, ne garde qu'une ligne.
      await share(objective.id, alice, bob, 'write');

      await expect(
        participants.execute({ objectiveId: objective.id, ownerId: alice.id, readerId: alice.id }),
      ).resolves.toMatchObject({ collaborators: [{ id: bob.id, right: 'write' }] });
    });
  });

  describe('la collaboration', () => {
    it("ne change de droit et ne se retire que par le propriétaire de l'objectif", async () => {
      const objective = await mainObjective(alice);
      const malloryObjective = await mainObjective(mallory, 'Objectif de Mallory');
      await share(objective.id, alice, bob, 'read');

      await expect(repository.updateRight(objective.id, bob.id, 'write', mallory.id)).resolves.toBeNull();
      await expect(
        repository.updateRight(malloryObjective.id, bob.id, 'write', mallory.id),
      ).resolves.toBeNull();
      // Un collaborateur ne change pas son propre droit.
      await expect(repository.updateRight(objective.id, bob.id, 'write', bob.id)).resolves.toBeNull();
      await expect(repository.deleteCollaboration(objective.id, bob.id, mallory.id)).resolves.toBe(false);
      await expect(repository.deleteCollaboration(objective.id, bob.id, bob.id)).resolves.toBe(false);
      await expect(repository.findCollaboration(objective.id, bob.id)).resolves.toMatchObject({
        right: 'read',
      });

      await expect(repository.updateRight(objective.id, bob.id, 'write', alice.id)).resolves.toMatchObject({
        objectiveId: objective.id,
        collaboratorId: bob.id,
        right: 'write',
      });
      await expect(repository.findCollaboration(objective.id, bob.id)).resolves.toMatchObject({
        right: 'write',
      });

      await expect(repository.deleteCollaboration(objective.id, bob.id, alice.id)).resolves.toBe(true);
      await expect(repository.deleteCollaboration(objective.id, bob.id, alice.id)).resolves.toBe(false);
      await expect(repository.findCollaboration(objective.id, bob.id)).resolves.toBeNull();
    });

    it("répond « introuvable » pour une personne qui n'est pas collaboratrice, même avec un id mal formé", async () => {
      const objective = await mainObjective(alice);
      await share(objective.id, alice, bob, 'read');

      for (const collaboratorId of [mallory.id, alice.id, 'pas-un-uuid']) {
        await expect(repository.findCollaboration(objective.id, collaboratorId)).resolves.toBeNull();
        await expect(
          repository.updateRight(objective.id, collaboratorId, 'write', alice.id),
        ).resolves.toBeNull();
        await expect(repository.deleteCollaboration(objective.id, collaboratorId, alice.id)).resolves.toBe(
          false,
        );
        await expect(repository.deleteOwnCollaboration(objective.id, collaboratorId)).resolves.toBe(false);
      }

      await expect(repository.findCollaboration(objective.id, bob.id)).resolves.toMatchObject({
        right: 'read',
      });
    });

    it("se quitte par la personne elle-même, sans toucher à celle d'une autre", async () => {
      const objective = await mainObjective(alice);
      await share(objective.id, alice, bob, 'write');
      await share(objective.id, alice, mallory, 'read');

      await expect(repository.deleteOwnCollaboration(objective.id, bob.id)).resolves.toBe(true);
      await expect(repository.deleteOwnCollaboration(objective.id, bob.id)).resolves.toBe(false);

      await expect(repository.findCollaboration(objective.id, bob.id)).resolves.toBeNull();
      await expect(repository.findCollaboration(objective.id, mallory.id)).resolves.toMatchObject({
        right: 'read',
      });
    });

    it("disparaît avec l'objectif, comme ses invitations", async () => {
      const objective = await mainObjective(alice);
      const kept = await mainObjective(alice, 'Apprendre le piano');
      await share(objective.id, alice, bob, 'write');
      await share(kept.id, alice, bob, 'read');
      const pending = await invite(objective.id, alice, mallory.email);
      await invite(kept.id, alice, mallory.email);

      await expect(objectives.delete(objective.id, alice.id)).resolves.toBe(true);

      await expect(repository.findCollaboration(objective.id, bob.id)).resolves.toBeNull();
      await expect(
        repository.acceptInvitation(pending.id, { id: mallory.id, email: mallory.email }),
      ).resolves.toBeNull();
      // Ce qui tenait à l'autre objectif reste.
      await expect(repository.findCollaboration(kept.id, bob.id)).resolves.toMatchObject({ right: 'read' });
      const received = await invitations.execute({ inviteeId: mallory.id });
      expect(received.invitations.filter((invitation) => invitation.id === pending.id)).toEqual([]);
      expect(received.invitations.map((invitation) => invitation.objectiveTitle)).toContain(
        'Apprendre le piano',
      );
    });
  });

  describe("la place d'un élément dans son arbre", () => {
    it("retrouve l'objectif principal et son propriétaire depuis un objectif, une étape profonde et un pas", async () => {
      const objective = await mainObjective(alice);
      const stage = await stageUnder(objective.id, alice);
      const deep = await stageUnder(stage.id, alice, 'Sous-étape');
      const onMain = await stepOn(objective.id, alice);
      const onDeep = await stepOn(deep.id, alice, 'Étirements');

      const main = {
        mainObjectiveId: objective.id,
        mainObjectiveTitle: 'Courir un marathon',
        ownerId: alice.id,
      };
      await expect(trees.locate(objective.id)).resolves.toEqual({ kind: 'main-objective', ...main });
      await expect(trees.locate(stage.id)).resolves.toEqual({ kind: 'stage', ...main });
      await expect(trees.locate(deep.id)).resolves.toEqual({ kind: 'stage', ...main });
      await expect(trees.locate(onMain.id)).resolves.toEqual({ kind: 'step', ...main });
      await expect(trees.locate(onDeep.id)).resolves.toEqual({ kind: 'step', ...main });
      await expect(trees.locate(testId('o'))).resolves.toBeNull();
    });
  });

  describe("l'annuaire des personnes", () => {
    it("retrouve le compte d'une adresse confirmée, sans la casse ni les espaces autour", async () => {
      const expected = { id: alice.id, name: 'Alice Martin', email: alice.email, emailConfirmed: true };

      await expect(people.findConfirmedByEmail(alice.email)).resolves.toEqual(expected);
      await expect(people.findConfirmedByEmail(`  ${alice.email.toUpperCase()} `)).resolves.toEqual(expected);
      await expect(people.findConfirmedByEmail(`inconnue-${testId('x')}@apex.test`)).resolves.toBeNull();
    });

    it("ne retrouve pas par son adresse un compte qui ne l'a pas confirmée", async () => {
      const unconfirmed = await createTestUser('pas-confirmee', { emailConfirmed: false });

      await expect(people.findConfirmedByEmail(unconfirmed.email)).resolves.toBeNull();
      await expect(people.findById(unconfirmed.id)).resolves.toMatchObject({
        id: unconfirmed.id,
        emailConfirmed: false,
      });
    });

    it("rend une personne par son id : son nom, ou son adresse si elle n'en a pas donné", async () => {
      await expect(people.findById(alice.id)).resolves.toEqual({
        id: alice.id,
        name: 'Alice Martin',
        email: alice.email,
        emailConfirmed: true,
      });
      await expect(people.findById(bob.id)).resolves.toEqual({
        id: bob.id,
        name: bob.email,
        email: bob.email,
        emailConfirmed: true,
      });
      await expect(people.findById(globalThis.crypto.randomUUID())).resolves.toBeNull();
      await expect(people.findById('pas-un-uuid')).resolves.toBeNull();
    });
  });

  describe('les lectures', () => {
    it('ne rend à une personne que les arbres où elle est collaboratrice, entiers, avec son droit et le propriétaire', async () => {
      const shared = await mainObjective(alice);
      const stage = await stageUnder(shared.id, alice);
      const deep = await stageUnder(stage.id, alice, 'Sous-étape');
      const onMain = await stepOn(shared.id, alice);
      const onDeep = await stepOn(deep.id, alice, 'Étirements');
      const notShared = await mainObjective(alice, 'Apprendre le piano');
      await stepOn(notShared.id, alice, 'Acheter un piano');
      // Des personnes neuves : celles du fichier collaborent déjà ailleurs.
      const reader = await createTestUser('lectrice');
      const stranger = await createTestUser('etrangere');
      const readerOwn = await mainObjective(reader, 'Objectif de la lectrice');
      await share(shared.id, alice, reader, 'write');
      // Une invitation en attente n'ouvre rien.
      await invite(notShared.id, alice, reader.email);

      const forReader = await sharedTree.execute({ collaboratorId: reader.id });

      expect(forReader.objectives).toEqual([
        {
          id: shared.id,
          title: 'Courir un marathon',
          description: '',
          why: '',
          dueDate: null,
          done: false,
          right: 'write',
          owner: { name: 'Alice Martin', email: alice.email },
          tasks: [{ id: onMain.id, title: 'Courir 5 km', importance: 4, urgency: 2, done: false }],
          subObjectives: [
            {
              id: stage.id,
              title: 'Préparer le corps',
              description: '',
              why: '',
              dueDate: null,
              done: false,
              tasks: [],
              subObjectives: [
                {
                  id: deep.id,
                  title: 'Sous-étape',
                  description: '',
                  why: '',
                  dueDate: null,
                  done: false,
                  tasks: [{ id: onDeep.id, title: 'Étirements', importance: 4, urgency: 2, done: false }],
                  subObjectives: [],
                },
              ],
            },
          ],
        },
      ]);

      // Ni la propriétaire, ni une personne étrangère n'y voient cet arbre.
      const forAlice = await sharedTree.execute({ collaboratorId: alice.id });
      expect(forAlice.objectives.map((objective) => objective.id)).not.toContain(shared.id);
      await expect(sharedTree.execute({ collaboratorId: stranger.id })).resolves.toEqual({ objectives: [] });

      // L'arbre de la personne reste le sien : un objectif partagé avec elle n'y figure pas.
      const own = await ownTree.execute({ ownerId: reader.id });
      expect(own.objectives.map((objective) => objective.id)).toEqual([readerOwn.id]);
    });

    it('rend plusieurs arbres partagés, chacun avec son droit et son propriétaire, par ordre de création', async () => {
      const reader = await createTestUser('lectrice');
      const first = await mainObjective(alice, 'Courir un marathon');
      const second = await mainObjective(bob, 'Écrire un roman');
      await stepOn(second.id, bob, 'Écrire le plan');
      // Acceptées dans l'ordre inverse de la création des objectifs.
      await share(second.id, bob, reader, 'read');
      await share(first.id, alice, reader, 'write');

      const { objectives: shared } = await sharedTree.execute({ collaboratorId: reader.id });

      expect(
        shared.map(({ id, right, owner, tasks }) => ({
          id,
          right,
          owner,
          steps: tasks.map((task) => task.title),
        })),
      ).toEqual([
        { id: first.id, right: 'write', owner: { name: 'Alice Martin', email: alice.email }, steps: [] },
        {
          id: second.id,
          right: 'read',
          owner: { name: bob.email, email: bob.email },
          steps: ['Écrire le plan'],
        },
      ]);
    });

    it("rend les participants d'un objectif principal à qui le lit au nom de son propriétaire, les invitations à lui seul", async () => {
      const objective = await mainObjective(alice);
      const stage = await stageUnder(objective.id, alice);
      await share(objective.id, alice, bob, 'write');
      const pending = await invite(objective.id, alice, mallory.email, 'read');

      const forOwner = await participants.execute({
        objectiveId: objective.id,
        ownerId: alice.id,
        readerId: alice.id,
      });

      expect(forOwner).toEqual({
        owner: { id: alice.id, name: 'Alice Martin', email: alice.email },
        collaborators: [{ id: bob.id, name: bob.email, email: bob.email, right: 'write' }],
        pendingInvitations: [
          { id: pending.id, email: mallory.email, right: 'read', createdAt: pending.createdAt },
        ],
      });

      // Un collaborateur (l'API lui donne l'id du propriétaire) : sans les invitations en attente.
      await expect(
        participants.execute({ objectiveId: objective.id, ownerId: alice.id, readerId: bob.id }),
      ).resolves.toEqual({ ...forOwner, pendingInvitations: [] });

      // Une autre personne, en son nom : introuvable. Une étape n'a pas de participants.
      await expect(
        participants.execute({ objectiveId: objective.id, ownerId: mallory.id, readerId: mallory.id }),
      ).resolves.toBeNull();
      await expect(
        participants.execute({ objectiveId: stage.id, ownerId: alice.id, readerId: alice.id }),
      ).resolves.toBeNull();
    });

    it("ne rend que les invitations faites à l'adresse confirmée de la personne", async () => {
      const objective = await mainObjective(alice);
      const unconfirmed = await createTestUser('pas-confirmee', { emailConfirmed: false });
      const forBob = await invite(objective.id, alice, bob.email, 'write');
      await invite(objective.id, alice, unconfirmed.email);

      const received = await invitations.execute({ inviteeId: bob.id });

      expect(received.invitations.filter((invitation) => invitation.id === forBob.id)).toEqual([
        {
          id: forBob.id,
          objectiveTitle: 'Courir un marathon',
          right: 'write',
          invitedBy: { name: 'Alice Martin', email: alice.email },
          createdAt: forBob.createdAt,
        },
      ]);

      // Ni une autre personne, ni la propriétaire, ni un compte à l'adresse non confirmée.
      const others = await Promise.all(
        [mallory.id, alice.id, unconfirmed.id].map((inviteeId) => invitations.execute({ inviteeId })),
      );
      for (const { invitations: seen } of others) {
        expect(seen.filter((invitation) => invitation.id === forBob.id)).toEqual([]);
      }
      expect(others[2]).toEqual({ invitations: [] });
    });
  });

  describe("hors de l'API", () => {
    it('les tables et les fonctions de la collaboration ne rendent rien à une personne connectée', async () => {
      const objective = await mainObjective(alice);
      await share(objective.id, alice, bob, 'write');
      const pending = await invite(objective.id, alice, mallory.email);

      // La propriétaire, le collaborateur et l'invitée : aucun ne passe par l'API de données.
      for (const person of [alice, bob, mallory]) {
        const client = await signedInDataClient(person);

        for (const table of ['objective_invitations', 'objective_collaborations'] as const) {
          const read = await client.from(table).select('*');
          expect(read.data ?? []).toEqual([]);
          expect(read.error?.code).toBe('42501');
        }

        const added = await client
          .from('objective_collaborations')
          .insert({ objective_id: objective.id, user_id: person.id, right: 'write' })
          .select();
        expect(added.data ?? []).toEqual([]);
        expect(added.error?.code).toBe('42501');

        const calls = await Promise.all([
          client.rpc('find_confirmed_account_by_email', { p_email: alice.email }),
          client.rpc('get_accounts', { p_ids: [alice.id, bob.id] }),
          client.rpc('accept_objective_invitation', {
            p_invitation_id: pending.id,
            p_user_id: person.id,
            p_email: mallory.email,
          }),
          client.rpc('locate_objective_tree', { p_element_id: objective.id }),
          client.rpc('get_shared_objectives', { p_user_id: bob.id }),
          client.rpc('get_shared_tasks', { p_user_id: bob.id }),
        ]);
        for (const call of calls) {
          expect(call.data ?? []).toEqual([]);
          expect(call.error?.code).toBe('42501');
        }
      }

      // Rien n'a bougé : l'invitation attend toujours, et Mallory n'est pas collaboratrice.
      await expect(repository.findInvitationByEmail(objective.id, mallory.email, alice.id)).resolves.toEqual(
        pending,
      );
      await expect(repository.findCollaboration(objective.id, mallory.id)).resolves.toBeNull();
    });
  });
});

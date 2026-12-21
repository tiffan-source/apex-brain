import { COLLABORATION_RIGHTS } from '@org/collaboration';
import { z } from 'zod';
import { dateOutputSchema, idSchema } from '../http/schemas';

export const invitationIdParam = idSchema;
/** L'id de la personne qui collabore. */
export const collaboratorIdParam = idSchema;

/** `read` : voir tout l'arbre ; `write` : y créer et y changer en plus. Aucun droit ne permet d'effacer. */
export const rightSchema = z.enum(COLLABORATION_RIGHTS);

// #region requêtes

export const inviteCollaboratorSchema = z.object({
  // Nettoyée avant d'être vérifiée : « Bob@Apex.test » et « bob@apex.test » sont la même adresse.
  email: z.string().trim().toLowerCase().pipe(z.email()).meta({ format: 'email' }),
  right: rightSchema,
});
export type InviteCollaboratorBody = z.infer<typeof inviteCollaboratorSchema>;

export const changeCollaboratorRightSchema = z.object({
  right: rightSchema,
});
export type ChangeCollaboratorRightBody = z.infer<typeof changeCollaboratorRightSchema>;

// #endregion

// #region réponses des gestes

/**
 * La demande d'invitation prise en compte. L'invitation, elle, n'existe pas encore : son issue n'est pas
 * dans cette réponse.
 */
export const invitationRequestResponseSchema = z.object({
  /** L'id de la demande, que portent les événements de son issue. */
  requestId: z.string(),
});

/** Un collaborateur : la personne (son nom vaut son adresse quand elle n'en a pas donné) et son droit. */
export const collaboratorResponseSchema = z.object({
  id: z.string(),
  name: z.string(),
  email: z.string(),
  right: rightSchema,
});

/** Le droit d'un collaborateur, une fois changé : l'id de la personne et son droit. */
export const collaboratorRightResponseSchema = z.object({
  id: z.string(),
  right: rightSchema,
});

/** Ce que l'invité vient de rejoindre. */
export const acceptedInvitationResponseSchema = z.object({
  objectiveId: z.string(),
  right: rightSchema,
});

// #endregion

// #region lectures BFF

export const sharedObjectiveTreeTaskSchema = z
  .object({
    id: z.string(),
    title: z.string(),
    importance: z.number(),
    urgency: z.number(),
    done: z.boolean(),
  })
  .meta({ id: 'SharedObjectiveTreeTask' });

export type SharedObjectiveTreeNodeResponse = {
  id: string;
  title: string;
  description: string;
  why: string;
  dueDate: string | null;
  done: boolean;
  tasks: z.infer<typeof sharedObjectiveTreeTaskSchema>[];
  subObjectives: SharedObjectiveTreeNodeResponse[];
};

/** Ce qu'un objectif partagé et ses étapes ont en commun, hors de ce qu'ils portent. */
const sharedNodeFields = {
  id: z.string(),
  title: z.string(),
  description: z.string(),
  why: z.string(),
  dueDate: dateOutputSchema.nullable(),
  /** Tel qu'enregistré en base : rien ne le tient à jour pour l'instant (`false` par défaut). */
  done: z.boolean(),
  tasks: z.array(sharedObjectiveTreeTaskSchema),
};

/**
 * Une étape d'un objectif partagé, avec ses pas et ses étapes emboîtées. De même forme que
 * `ObjectiveTreeNode`, déclaré à part : la collaboration a son propre type de nœud.
 */
export const sharedObjectiveTreeNodeSchema: z.ZodType<SharedObjectiveTreeNodeResponse> = z
  .object({
    ...sharedNodeFields,
    get subObjectives() {
      return z.array(sharedObjectiveTreeNodeSchema);
    },
  })
  .meta({ id: 'SharedObjectiveTreeNode' });

/** Un objectif principal partagé avec la personne : son arbre, son droit, et à qui il est. */
export const sharedObjectiveSchema = z
  .object({
    ...sharedNodeFields,
    subObjectives: z.array(sharedObjectiveTreeNodeSchema),
    /** Le droit de la personne sur cet arbre. */
    right: rightSchema,
    /** Le propriétaire de l'objectif. */
    owner: z.object({ name: z.string(), email: z.string() }),
  })
  .meta({ id: 'SharedObjective' });

export const sharedObjectiveTreeResponseSchema = z.object({
  /** Les objectifs principaux où la personne est collaboratrice, chacun avec tout son arbre. */
  objectives: z.array(sharedObjectiveSchema),
});

export const participantsResponseSchema = z.object({
  owner: z.object({ id: z.string(), name: z.string(), email: z.string() }),
  collaborators: z.array(collaboratorResponseSchema),
  /** Les invitations sans réponse. Vide pour un collaborateur : elles ne regardent que le propriétaire. */
  pendingInvitations: z.array(
    z.object({
      id: z.string(),
      email: z.string(),
      right: rightSchema,
      createdAt: dateOutputSchema,
    }),
  ),
});

export const invitationsResponseSchema = z.object({
  /** Les invitations faites à l'adresse du compte de la personne. */
  invitations: z.array(
    z.object({
      id: z.string(),
      objectiveTitle: z.string(),
      /** Le droit proposé. */
      right: rightSchema,
      invitedBy: z.object({ name: z.string(), email: z.string() }),
      createdAt: dateOutputSchema,
    }),
  ),
});

// #endregion

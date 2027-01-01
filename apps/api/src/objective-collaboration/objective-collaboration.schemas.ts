import { z } from 'zod';

export const changeCollaboratorRightSchema = z.object({
  /** Le droit sur tout l'arbre de l'objectif : la lecture, ou l'écriture. */
  right: z.enum(['read', 'write']),
});
export type ChangeCollaboratorRightBody = z.infer<typeof changeCollaboratorRightSchema>;

export const collaborationRequestResponseSchema = z.object({
  /** L'id de la demande : celui de l'événement qui en donnera l'issue. */
  requestId: z.string(),
});

import { z } from 'zod';

export const objectiveParticipantsResponseSchema = z.object({
  /** Le propriétaire, seul pour l'instant : un objectif n'a pas encore de collaborateurs. */
  participants: z.array(z.object({ id: z.string(), isOwner: z.boolean() })),
});

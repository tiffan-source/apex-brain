import { z } from 'zod';

export const objectiveParticipantsResponseSchema = z.object({
  /** Le propriétaire (`isOwner`) et les collaborateurs. */
  participants: z.array(z.object({ id: z.string(), isOwner: z.boolean() })),
});

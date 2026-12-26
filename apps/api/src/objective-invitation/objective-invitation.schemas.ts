import { z } from 'zod';

export const inviteToObjectiveSchema = z.object({
  email: z.string().trim().toLowerCase().max(254).pipe(z.email()).meta({ format: 'email' }),
  /** La lecture, seule pour l'instant. */
  right: z.enum(['read']),
});
export type InviteToObjectiveBody = z.infer<typeof inviteToObjectiveSchema>;

export const invitationRequestResponseSchema = z.object({
  /** L'id de la demande : celui de l'événement qui en donnera l'issue. */
  requestId: z.string(),
});

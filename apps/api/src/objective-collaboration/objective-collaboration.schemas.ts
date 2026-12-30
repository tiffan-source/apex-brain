import { z } from 'zod';

export const collaborationRequestResponseSchema = z.object({
  /** L'id de la demande : celui de l'événement qui en donnera l'issue. */
  requestId: z.string(),
});

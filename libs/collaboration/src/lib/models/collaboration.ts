/** Ce qu'on partage : un type et un id. Le domaine n'en sait pas plus. */
export interface SharedResource {
  type: string;
  id: string;
}

/** Le droit d'un collaborateur. La lecture, seule pour l'instant. */
export type CollaborationRight = 'read';

/**
 * Le lien entre un collaborateur et une ressource partagée, avec son droit.
 *
 * Elle naît quand l'invité accepte, et prend fin quand le collaborateur quitte la ressource ou en est retiré.
 */
export class Collaboration {
  constructor(
    readonly collaboratorId: string,
    readonly resource: SharedResource,
    readonly right: CollaborationRight,
  ) {}
}

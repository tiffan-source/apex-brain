// Les gestes de la collaboration, chacun nommé d'après ce que fait la personne.
export * from './lib/usecases/invite-collaborator.usecase';
export * from './lib/usecases/cancel-invitation.usecase';
export * from './lib/usecases/change-collaborator-right.usecase';
export * from './lib/usecases/remove-collaborator.usecase';
export * from './lib/usecases/leave-objective.usecase';
export * from './lib/usecases/accept-invitation.usecase';
export * from './lib/usecases/decline-invitation.usecase';

// La place d'une personne sur un arbre : ce que l'entrée de l'API demande avant une commande.
export * from './lib/tree-places';

export * from './lib/protocols/collaboration.repository';
export * from './lib/protocols/tree-locator';
export * from './lib/protocols/account-lookup';
export * from './lib/protocols/invitation-email-composer';
export * from './lib/protocols/email-sender';

export * from './lib/models/right';
export * from './lib/models/invitation';
export * from './lib/models/collaboration';
export * from './lib/utils/email-address';

export * from './lib/errors/objective-not-found.error';
export * from './lib/errors/not-a-main-objective.error';
export * from './lib/errors/cannot-invite-yourself.error';
export * from './lib/errors/already-invited.error';
export * from './lib/errors/already-collaborator.error';
export * from './lib/errors/invitation-not-found.error';
export * from './lib/errors/collaborator-not-found.error';
export * from './lib/errors/owner-cannot-leave.error';
export * from './lib/errors/fail-to-send-invitation.error';

export * from './lib/memory/in-memory-email-sender';
export * from './lib/memory/in-memory-invitation-email-composer';

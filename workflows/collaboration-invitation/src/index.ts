// Le geste d'inviter, mené de bout en bout : la machine (`workflow/machine.ts`) ne sort pas de la lib.
export * from './lib/workflow/invite-collaborator.workflow';
export * from './lib/model/invitation.model';

// Les ports que le workflow déclare lui-même, et ce qui les remplace sans service d'e-mail.
export * from './lib/workflow/actors.protocols';
export * from './lib/memory/in-memory-email-sender';
export * from './lib/memory/in-memory-invitation-email-composer';

export * from './lib/errors/fail-to-send-invitation.error';
export * from './lib/errors/not-a-main-objective.error';

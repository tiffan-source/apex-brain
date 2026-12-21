import { z } from 'zod';

const commaSeparated = z
  .string()
  .default('')
  .transform((value) =>
    value
      .split(',')
      .map((item) => item.trim())
      .filter(Boolean),
  );

/**
 * La configuration du serveur, lue dans les variables d'environnement et validée au démarrage :
 * une variable manquante ou mal formée arrête le serveur avec un message clair, plutôt qu'une
 * panne plus tard, à la première requête qui en a besoin.
 */
export const environmentSchema = z
  .object({
    NODE_ENV: z.enum(['development', 'production', 'test']).default('development'),
    PORT: z.coerce.number().int().positive().default(3000),
    HOST: z.string().default('0.0.0.0'),
    CORS_ORIGINS: commaSeparated,
    TRUST_PROXY: z.stringbool().default(false),
    SWAGGER_ENABLED: z.stringbool().default(true),
    LOG_FORMAT: z.enum(['pretty', 'json']).default('pretty'),

    SUPABASE_URL: z.url(),
    SUPABASE_PUBLISHABLE_KEY: z.string().min(1),
    SUPABASE_SECRET_KEY: z.string().min(1),

    GEMINI_API_KEY: z.string().min(1),
    GEMINI_MODEL: z.string().min(1).default('gemini-3.8-flash'),

    /**
     * Où vit l'état des workflows (l'assistant, l'invitation), chacun dans son stockage : `firestore`, ou
     * `memory` pour le développement et les tests. L'état d'une instance terminée y reste : en mémoire, sa
     * trace s'arrête au redémarrage.
     */
    WORKFLOW_STATE_STORE: z.enum(['firestore', 'memory']).default('firestore'),
    /** Où vivent les règles et le journal d'usage d'Akari (docs/adr/0009-droits-akari.md). */
    AKARI_ACCESS_STORE: z.enum(['firestore', 'memory']).default('firestore'),
    FIREBASE_PROJECT_ID: z.string().optional(),
    FIREBASE_CLIENT_EMAIL: z.string().optional(),
    FIREBASE_PRIVATE_KEY: z.string().optional(),
    FIREBASE_DATABASE_ID: z.string().optional(),

    ASSISTANT_IDLE_TIMEOUT_MINUTES: z.coerce.number().positive().default(30),

    /**
     * Les e-mails d'invitation (docs/adr/0012-collaboration-sur-un-objectif.md) : `resend`, rédigés
     * d'après leur modèle dans Firestore et envoyés par Resend, ou `memory` pour le développement et
     * les tests (une rédaction fixe, rien ne part, tout reste dans une boîte d'envoi).
     */
    INVITATION_MAILER: z.enum(['resend', 'memory']).default('resend'),
    RESEND_API_KEY: z.string().optional(),
    /** L'adresse d'expédition, sur un domaine vérifié chez Resend : `Apex <invitations@exemple.fr>`. */
    INVITATION_EMAIL_FROM: z.string().optional(),

    THROTTLE_DEFAULT_LIMIT: z.coerce.number().int().positive().default(300),
    THROTTLE_AUTH_LIMIT: z.coerce.number().int().positive().default(10),
    THROTTLE_ASSISTANT_MESSAGE_LIMIT: z.coerce.number().int().positive().default(20),
  })
  .superRefine((environment, context) => {
    // Ce qui va dans Firestore a besoin du projet ; tout en mémoire, Firebase n'est pas requis. Le
    // modèle des e-mails d'invitation y vit quand ils partent par Resend.
    const inFirestore = [
      ...(['WORKFLOW_STATE_STORE', 'AKARI_ACCESS_STORE'] as const)
        .filter((store) => environment[store] === 'firestore')
        .map((store) => `${store}=firestore`),
      ...(environment.INVITATION_MAILER === 'resend' ? ['INVITATION_MAILER=resend'] : []),
    ];

    if (inFirestore.length > 0 && !environment.FIREBASE_PROJECT_ID) {
      context.addIssue({
        code: 'custom',
        path: ['FIREBASE_PROJECT_ID'],
        message: `requis quand ${inFirestore.join(' ou ')}`,
      });
    }

    // Un vrai envoi a besoin de la clé et de l'expéditeur ; le lien vers le client web est dans le modèle.
    if (environment.INVITATION_MAILER === 'resend') {
      for (const variable of ['RESEND_API_KEY', 'INVITATION_EMAIL_FROM'] as const) {
        if (!environment[variable]) {
          context.addIssue({
            code: 'custom',
            path: [variable],
            message: 'requis quand INVITATION_MAILER=resend',
          });
        }
      }
    }
  });

export type Environment = z.infer<typeof environmentSchema>;

export class InvalidEnvironmentError extends Error {
  constructor(issues: string[]) {
    super(`Configuration invalide :\n${issues.map((issue) => `  - ${issue}`).join('\n')}`);
    this.name = 'InvalidEnvironmentError';
  }
}

/** Lire et valider la configuration (par défaut, `process.env`). */
export function loadEnvironment(source: Record<string, string | undefined> = process.env): Environment {
  // Une variable vide vaut une variable absente : les valeurs par défaut s'appliquent.
  const defined = Object.fromEntries(
    Object.entries(source).filter(([, value]) => value !== undefined && value !== ''),
  );
  const parsed = environmentSchema.safeParse(defined);

  if (!parsed.success) {
    throw new InvalidEnvironmentError(
      parsed.error.issues.map((issue) => `${issue.path.join('.') || '(racine)'} : ${issue.message}`),
    );
  }

  return parsed.data;
}

/** Le jeton d'injection de la configuration validée. */
export const APP_ENVIRONMENT = Symbol('APP_ENVIRONMENT');

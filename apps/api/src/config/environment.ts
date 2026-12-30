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

    WORKFLOW_STATE_STORE: z.enum(['firestore', 'memory']).default('firestore'),
    /** Où vivent les règles et le journal d'usage d'Akari (docs/adr/0009-droits-akari.md). */
    AKARI_ACCESS_STORE: z.enum(['firestore', 'memory']).default('firestore'),
    FIREBASE_PROJECT_ID: z.string().optional(),
    FIREBASE_CLIENT_EMAIL: z.string().optional(),
    FIREBASE_PRIVATE_KEY: z.string().optional(),
    FIREBASE_DATABASE_ID: z.string().optional(),

    /**
     * OpenFGA, qui décide des accès (docs/adr/0015-openfga-decide-de-l-acces.md) : son adresse, le magasin
     * d'Apex, la version du modèle à appliquer, et la clé qu'il attend, s'il en attend une. Facultatif tant
     * qu'il n'est pas déployé : sans lui, personne ne peut consulter les participants d'un objectif, et le
     * reste de l'API n'en dépend pas. Avec lui, créer un objectif en dépend : son propriétaire s'y enregistre.
     */
    FGA_API_URL: z.url().optional(),
    FGA_STORE_ID: z.ulid().optional(),
    FGA_MODEL_ID: z.ulid().optional(),
    FGA_API_TOKEN: z.string().optional(),

    /**
     * L'envoi des e-mails (docs/adr/0016-invitation-generique-workflow-par-ressource.md) : par Resend, ou gardés
     * en mémoire sans qu'aucun ne parte. Avec Resend, il faut sa clé, l'expéditeur (à une adresse d'un domaine
     * vérifié) et l'adresse du client web, où mène l'e-mail.
     */
    EMAIL_SENDER: z.enum(['resend', 'memory']).default('resend'),
    RESEND_API_KEY: z.string().optional(),
    EMAIL_FROM: z.string().optional(),
    WEB_APP_URL: z.url({ protocol: /^https?$/ }).optional(),

    ASSISTANT_IDLE_TIMEOUT_MINUTES: z.coerce.number().positive().default(30),

    THROTTLE_DEFAULT_LIMIT: z.coerce.number().int().positive().default(300),
    THROTTLE_AUTH_LIMIT: z.coerce.number().int().positive().default(10),
    THROTTLE_ASSISTANT_MESSAGE_LIMIT: z.coerce.number().int().positive().default(20),
  })
  .superRefine((environment, context) => {
    // Ce qui va dans Firestore a besoin du projet ; tout en mémoire, Firebase n'est pas requis.
    const inFirestore = (['WORKFLOW_STATE_STORE', 'AKARI_ACCESS_STORE'] as const).filter(
      (store) => environment[store] === 'firestore',
    );

    if (inFirestore.length > 0 && !environment.FIREBASE_PROJECT_ID) {
      context.addIssue({
        code: 'custom',
        path: ['FIREBASE_PROJECT_ID'],
        message: `requis quand ${inFirestore.map((store) => `${store}=firestore`).join(' ou ')}`,
      });
    }

    if (environment.EMAIL_SENDER === 'resend') {
      for (const missing of (['RESEND_API_KEY', 'EMAIL_FROM', 'WEB_APP_URL'] as const).filter(
        (variable) => !environment[variable],
      )) {
        context.addIssue({ code: 'custom', path: [missing], message: 'requis quand EMAIL_SENDER=resend' });
      }
    }

    const openFga = ['FGA_API_URL', 'FGA_STORE_ID', 'FGA_MODEL_ID'] as const;

    if (openFga.some((variable) => environment[variable])) {
      for (const missing of openFga.filter((variable) => !environment[variable])) {
        context.addIssue({
          code: 'custom',
          path: [missing],
          message: `requis (${openFga.join(', ')} vont ensemble)`,
        });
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

import { InvalidEnvironmentError, loadEnvironment } from './environment';

const minimal = {
  SUPABASE_URL: 'http://127.0.0.1:54321',
  SUPABASE_PUBLISHABLE_KEY: 'publishable',
  SUPABASE_SECRET_KEY: 'secret',
  GEMINI_API_KEY: 'gemini',
  FIREBASE_PROJECT_ID: 'apex',
  RESEND_API_KEY: 're_test',
  EMAIL_FROM: 'Apex <apex@apex.test>',
  WEB_APP_URL: 'https://apex.test',
};

describe('loadEnvironment', () => {
  it('applique les valeurs par défaut', () => {
    expect(loadEnvironment(minimal)).toMatchObject({
      NODE_ENV: 'development',
      PORT: 3000,
      CORS_ORIGINS: [],
      TRUST_PROXY: false,
      SWAGGER_ENABLED: true,
      GEMINI_MODEL: 'gemini-3.8-flash',
      WORKFLOW_STATE_STORE: 'firestore',
      AKARI_ACCESS_STORE: 'firestore',
      EMAIL_SENDER: 'resend',
      ASSISTANT_IDLE_TIMEOUT_MINUTES: 30,
    });
  });

  it('lit les listes, les booléens et les nombres', () => {
    expect(
      loadEnvironment({
        ...minimal,
        PORT: '8080',
        CORS_ORIGINS: 'http://localhost:4200, https://apex.app',
        TRUST_PROXY: 'true',
        SWAGGER_ENABLED: '0',
      }),
    ).toMatchObject({
      PORT: 8080,
      CORS_ORIGINS: ['http://localhost:4200', 'https://apex.app'],
      TRUST_PROXY: true,
      SWAGGER_ENABLED: false,
    });
  });

  it('dit tout ce qui manque, en une fois', () => {
    expect(() => loadEnvironment({ SUPABASE_URL: 'pas une url', GEMINI_API_KEY: '' })).toThrow(
      InvalidEnvironmentError,
    );

    try {
      loadEnvironment({ SUPABASE_URL: 'pas une url' });
    } catch (error) {
      const message = (error as Error).message;
      expect(message).toContain('SUPABASE_URL');
      expect(message).toContain('SUPABASE_SECRET_KEY');
      expect(message).toContain('GEMINI_API_KEY');
    }
  });

  it("exige le projet Firebase quand l'état des workflows va dans Firestore", () => {
    const { FIREBASE_PROJECT_ID: _, ...withoutFirebase } = minimal;

    expect(() => loadEnvironment(withoutFirebase)).toThrow(/FIREBASE_PROJECT_ID/);
  });

  it("exige le projet Firebase quand les règles et le journal d'Akari vont dans Firestore, même avec l'état des workflows en mémoire", () => {
    const { FIREBASE_PROJECT_ID: _unused, ...withoutFirebase } = minimal;

    expect(() => loadEnvironment({ ...withoutFirebase, WORKFLOW_STATE_STORE: 'memory' })).toThrow(
      /FIREBASE_PROJECT_ID.*AKARI_ACCESS_STORE=firestore/,
    );
    expect(() => loadEnvironment({ ...withoutFirebase, AKARI_ACCESS_STORE: 'memory' })).toThrow(
      /FIREBASE_PROJECT_ID.*WORKFLOW_STATE_STORE=firestore/,
    );
  });

  it("n'exige pas Firebase quand rien ne va dans Firestore : l'état des workflows et les droits d'Akari en mémoire", () => {
    const { FIREBASE_PROJECT_ID: _unused, ...withoutFirebase } = minimal;

    expect(
      loadEnvironment({ ...withoutFirebase, WORKFLOW_STATE_STORE: 'memory', AKARI_ACCESS_STORE: 'memory' }),
    ).toMatchObject({ WORKFLOW_STATE_STORE: 'memory', AKARI_ACCESS_STORE: 'memory' });
  });

  it('démarre sans OpenFGA, mais refuse une adresse sans son magasin ni son modèle', () => {
    expect(loadEnvironment(minimal).FGA_API_URL).toBeUndefined();
    expect(() => loadEnvironment({ ...minimal, FGA_API_URL: 'http://localhost:8080' })).toThrow(
      /FGA_STORE_ID[^]*FGA_MODEL_ID/,
    );
  });

  it('exige de quoi envoyer les e-mails, sauf quand ils restent en mémoire', () => {
    const { RESEND_API_KEY: _key, EMAIL_FROM: _from, WEB_APP_URL: _url, ...withoutEmail } = minimal;

    expect(() => loadEnvironment(withoutEmail)).toThrow(/RESEND_API_KEY[^]*EMAIL_FROM[^]*WEB_APP_URL/);
    expect(loadEnvironment({ ...withoutEmail, EMAIL_SENDER: 'memory' })).toMatchObject({
      EMAIL_SENDER: 'memory',
    });
  });
});

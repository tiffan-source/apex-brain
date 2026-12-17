import { InvalidEnvironmentError, loadEnvironment } from './environment';

const minimal = {
  SUPABASE_URL: 'http://127.0.0.1:54321',
  SUPABASE_PUBLISHABLE_KEY: 'publishable',
  SUPABASE_SECRET_KEY: 'secret',
  GEMINI_API_KEY: 'gemini',
  FIREBASE_PROJECT_ID: 'apex',
  RESEND_API_KEY: 're_test',
  INVITATION_EMAIL_FROM: 'Apex <invitations@apex.test>',
  WEB_CLIENT_URL: 'https://apex.test',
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
      INVITATION_MAILER: 'resend',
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

  it("exige la clé, l'expéditeur et l'adresse du client web quand les e-mails d'invitation partent par Resend", () => {
    const {
      RESEND_API_KEY: _key,
      INVITATION_EMAIL_FROM: _from,
      WEB_CLIENT_URL: _url,
      ...withoutMailer
    } = minimal;

    try {
      loadEnvironment(withoutMailer);
      expect.unreachable('la configuration aurait dû être refusée');
    } catch (error) {
      expect(error).toBeInstanceOf(InvalidEnvironmentError);
      const message = (error as Error).message;
      expect(message).toMatch(/RESEND_API_KEY : requis quand INVITATION_MAILER=resend/);
      expect(message).toMatch(/INVITATION_EMAIL_FROM : requis quand INVITATION_MAILER=resend/);
      expect(message).toMatch(/WEB_CLIENT_URL : requis quand INVITATION_MAILER=resend/);
    }

    expect(() => loadEnvironment({ ...minimal, WEB_CLIENT_URL: undefined })).toThrow(/WEB_CLIENT_URL/);
  });

  it("n'exige rien de Resend quand les e-mails d'invitation restent en mémoire", () => {
    const {
      RESEND_API_KEY: _key,
      INVITATION_EMAIL_FROM: _from,
      WEB_CLIENT_URL: _url,
      ...withoutMailer
    } = minimal;

    expect(loadEnvironment({ ...withoutMailer, INVITATION_MAILER: 'memory' })).toMatchObject({
      INVITATION_MAILER: 'memory',
    });
  });

  it("refuse une adresse du client web qui n'est pas un lien http(s) : elle part dans un e-mail", () => {
    for (const WEB_CLIENT_URL of ['apex.test', 'javascript:alert(1)', 'ftp://apex.test']) {
      expect(() => loadEnvironment({ ...minimal, WEB_CLIENT_URL })).toThrow(/WEB_CLIENT_URL/);
    }

    expect(loadEnvironment({ ...minimal, WEB_CLIENT_URL: 'http://localhost:4200' }).WEB_CLIENT_URL).toBe(
      'http://localhost:4200',
    );
  });
});

import { FakeFirestore } from '../testing/fake-firestore';
import { FirebaseInvitationEmailComposer } from './firebase-invitation-email-composer';

const PATH = 'email-templates/collaboration-invitation';

const template = {
  subject: '{{inviterName}} vous invite à collaborer sur Apex',
  text: '{{inviter}} vous invite à collaborer à son objectif « {{objectiveTitle}} » : https://apex.test/app',
  html: '<p><strong>{{ inviter }}</strong> : « {{objectiveTitle}} ». <a href="https://apex.test/app">Rejoindre Apex</a></p>',
};

const content = {
  invitedBy: { name: 'Alice Martin', email: 'alice@apex.test' },
  objectiveTitle: 'Courir un marathon',
};

const composerWith = (document?: Record<string, unknown>) => {
  const firestore = new FakeFirestore();
  if (document) firestore.put(PATH, document);
  return { firestore, composer: new FirebaseInvitationEmailComposer({ db: firestore }) };
};

describe("E-mail d'invitation rédigé d'après son modèle dans Firestore", () => {
  it('remplit le sujet, le texte et le HTML du modèle avec qui invite et sur quel objectif', async () => {
    const { composer } = composerWith(template);

    await expect(composer.compose(content)).resolves.toEqual({
      subject: 'Alice Martin vous invite à collaborer sur Apex',
      text: 'Alice Martin (alice@apex.test) vous invite à collaborer à son objectif « Courir un marathon » : https://apex.test/app',
      html: '<p><strong>Alice Martin (alice@apex.test)</strong> : « Courir un marathon ». <a href="https://apex.test/app">Rejoindre Apex</a></p>',
    });
  });

  it("ne répète pas l'adresse du propriétaire qui n'a pas donné de nom", async () => {
    const { composer } = composerWith({ ...template, text: '{{inviter}}' });

    const email = await composer.compose({
      ...content,
      invitedBy: { name: 'alice@apex.test', email: 'alice@apex.test' },
    });

    expect(email.text).toBe('alice@apex.test');
  });

  it("neutralise le HTML d'un titre ou d'un nom, et garde chaque valeur et le sujet sur une ligne", async () => {
    const { composer } = composerWith(template);

    const { subject, text, html } = await composer.compose({
      invitedBy: { name: 'Mallory <b>&\r\nBcc: tout@le.monde', email: 'mallory@apex.test' },
      objectiveTitle: '<script>alert("x")</script> & <img src=x onerror=1>',
    });

    expect(html).not.toContain('<script>');
    expect(html).not.toContain('<img');
    expect(html).not.toContain('<b>');
    expect(html).toContain('&lt;script&gt;alert(&quot;x&quot;)&lt;/script&gt; &amp; &lt;img src=x onerror=1&gt;');
    // Le texte brut, lui, dit le titre tel quel.
    expect(text).toContain('<script>alert("x")</script> & <img src=x onerror=1>');
    expect(text).not.toMatch(/[\r\n]/);
    expect(subject).toBe('Mallory <b>& Bcc: tout@le.monde vous invite à collaborer sur Apex');
  });

  it("pose les valeurs en une passe : un {{…}} écrit dans un titre reste du texte", async () => {
    const { composer } = composerWith(template);

    const { text } = await composer.compose({ ...content, objectiveTitle: '{{inviterEmail}} {{inconnue}}' });

    expect(text).toContain('« {{inviterEmail}} {{inconnue}} »');
  });

  it("garde un sujet de modèle sur une ligne, même saisi avec un saut de ligne dans la console", async () => {
    const { composer } = composerWith({ ...template, subject: 'Invitation\nde {{inviterName}}' });

    await expect(composer.compose(content)).resolves.toMatchObject({ subject: 'Invitation de Alice Martin' });
  });

  it('relit le modèle à chaque invitation : un réglage fait dans la console vaut dès la suivante', async () => {
    const { firestore, composer } = composerWith(template);
    await composer.compose(content);

    firestore.put(PATH, { ...template, subject: 'Nouveau sujet pour {{inviterName}}' });

    await expect(composer.compose(content)).resolves.toMatchObject({ subject: 'Nouveau sujet pour Alice Martin' });
  });

  it("refuse de rédiger sans modèle, en nommant le document attendu", async () => {
    const { composer } = composerWith();

    await expect(composer.compose(content)).rejects.toThrow(`no document ${PATH}`);
  });

  it.each([
    ['sans sujet', { text: template.text, html: template.html }, 'subject'],
    ['un texte vide', { ...template, text: '  ' }, 'text'],
    ['un HTML qui n’est pas du texte', { ...template, html: 42 }, 'html'],
  ])('refuse un modèle mal saisi (%s), en nommant le champ', async (_case, document, field) => {
    const { composer } = composerWith(document);

    await expect(composer.compose(content)).rejects.toThrow(
      new RegExp(`Malformed invitation e-mail template in ${PATH}: .*${field}`),
    );
  });

  it('refuse une variable inconnue plutôt que de la laisser telle quelle dans l’e-mail', async () => {
    const { composer } = composerWith({ ...template, html: '<p>{{objectifTitle}}</p>' });

    await expect(composer.compose(content)).rejects.toThrow(/unknown variable \{\{objectifTitle\}\} in html/);
  });

  it('laisse remonter une panne de Firestore', async () => {
    const { firestore, composer } = composerWith(template);
    const outage = new Error('14 UNAVAILABLE: No connection established');
    firestore.goDown(outage);

    await expect(composer.compose(content)).rejects.toBe(outage);
  });
});

import { compose, EmailVariables } from './compose';

describe('compose', () => {
  const template = {
    subject: 'Bonjour {{firstname}}',
    text: '{{firstname}}, il vous reste {{ count }} pas. À bientôt, {{firstname}}.',
    html: '<p>{{firstname}}</p>',
  };

  it('remplit le sujet, le texte et le HTML, avec des variables ajoutées au fur et à mesure', () => {
    const variables: EmailVariables = {};
    variables['firstname'] = 'Alice';
    variables['count'] = 0;

    expect(compose(template, variables)).toEqual({
      subject: 'Bonjour Alice',
      text: 'Alice, il vous reste 0 pas. À bientôt, Alice.',
      html: '<p>Alice</p>',
    });
  });

  it('remplit un autre template avec les mêmes variables, et ignore celles dont il ne se sert pas', () => {
    const other = { subject: 'Au revoir', text: 'Au revoir {{firstname}}', html: '<b>Au revoir</b>' };

    expect(compose(other, { firstname: 'Alice', count: 3 })).toEqual({
      subject: 'Au revoir',
      text: 'Au revoir Alice',
      html: '<b>Au revoir</b>',
    });
  });

  it('nomme chaque variable qui manque, une seule fois', () => {
    expect(() => compose(template)).toThrow(/^Missing email variables: firstname, count$/);
  });

  it("ne prend pas une propriété héritée de l'objet pour une valeur", () => {
    expect(() => compose({ ...template, text: '{{constructor}}' }, { firstname: 'Alice' })).toThrow(
      /constructor/,
    );
  });

  it('échappe les valeurs dans le HTML seulement', () => {
    const content = compose(
      { subject: '{{name}}', text: '{{name}}', html: '<a title="{{name}}">{{name}}</a>' },
      { name: `<b>"L'été" & co</b>` },
    );
    const escaped = '&lt;b&gt;&quot;L&#39;été&quot; &amp; co&lt;/b&gt;';

    expect(content).toEqual({
      subject: `<b>"L'été" & co</b>`,
      text: `<b>"L'été" & co</b>`,
      html: `<a title="${escaped}">${escaped}</a>`,
    });
  });

  it("n'interprète pas une valeur : ni variable, ni motif de remplacement", () => {
    expect(compose({ subject: '{{a}}', text: '{{a}}', html: '{{a}}' }, { a: '{{b}} $&' })).toEqual({
      subject: '{{b}} $&',
      text: '{{b}} $&',
      html: '{{b}} $&amp;',
    });
  });
});

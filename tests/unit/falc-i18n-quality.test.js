/**
 * Automatic checks (« contrôle automatique », owner instruction 09/12/2026) of the French easy-to-read texts (scripts/falc-check.mjs) and of the
 * interface translations (scripts/i18n-quality.mjs). The rules are tested on fixed examples, then the whole corpus is held at its post-fix level
 * (09/12/2026): a new defect fails CI. These checks are not a « relecture FALC » nor a « traduction native validée ».
 */
import { describe, expect, it } from 'vitest';
import { checkUnit, parseCsv, run as runFalc, sentencesOf } from '../../scripts/falc-check.mjs';
import { LABEL, checkString, digitsOf, protectedTerms, run as runI18n } from '../../scripts/i18n-quality.mjs';

const rules = (text) => checkUnit({ id: 't', source: 'test', text }).map((f) => f.rule);

describe('FALC automatic check — rules', () => {
  it('sentence length, one idea per sentence', () => {
    expect(rules('Le site est gratuit.')).toEqual([]);
    expect(rules('Un deux trois quatre cinq six sept huit neuf dix onze douze treize quatorze quinze seize dix-sept dix-huit dix-neuf vingt vingt-et-un.')).toContain('long_sentence');
    expect(rules('Vous voyez qui vous protège et ce que la personne fait.')).toContain('subordinates');
    expect(sentencesOf('Une phrase. Une autre !\nFin')).toEqual(['Une phrase.', 'Une autre !', 'Fin']);
  });
  it('an acronym is explained at first use', () => {
    expect(rules('Allez à la CAF.')).toContain('acronym');
    expect(rules('Le CCAS, c’est le service social de la mairie.\nAllez au CCAS.')).not.toContain('acronym');
    expect(rules('La Caisse d’allocations familiales verse l’aide. La CAF répond.')).not.toContain('acronym');
    expect(rules('Le XYZT décide.')).toContain('acronym_unknown');
  });
  it('numbers, negations, passive voice, punctuation, Roman numerals, emphasis', () => {
    expect(rules('Une réduction de 80 % est possible.')).toContain('percent');
    expect(rules('Le plafond est de 25 000 euros.')).toContain('big_number');
    expect(rules('Ce n’est pas impossible sans aide.')).toContain('double_negation');
    expect(rules('Sans code, votre visite est comptée sans votre nom.')).not.toContain('double_negation');
    expect(rules('La personne ne peut pas venir.')).not.toContain('double_negation');
    expect(rules('La demande est étudiée par la mairie.')).toContain('passive');
    expect(rules('Venez (si vous pouvez) ; merci.')).toContain('punctuation');
    expect(rules('Lisez le titre IV du code.')).toContain('roman');
    expect(rules('Lisez *bien* la fiche.')).toContain('emphasis');
    expect(rules('ATTENTION à la date.')).toContain('emphasis');
  });
  it('reads the CSV seed files (quotes, doubled quotes, commas)', () => {
    expect(parseCsv('a,b\n"x, y","he said ""hi"""\n')).toEqual([['a', 'b'], ['x, y', 'he said "hi"']]);
  });
});

describe('FALC automatic check — corpus at its post-fix level (09/12/2026)', () => {
  const r = runFalc();
  const errors = (source) => r.findings.filter((f) => f.source === source && f.severity === 'error');
  it('labelled as an automatic check, never as a FALC review', () => {
    expect(r.label).toMatch(/contrôle automatique/);
    expect(r.label).toMatch(/^contrôle automatique/);
    expect(r.label).not.toMatch(/(?<!pas une )relecture FALC/);
    expect(r.perSource.drafts).toBeGreaterThanOrEqual(12);
    expect(r.perSource.interface).toBeGreaterThanOrEqual(4);
  });
  it('simplified page drafts: only the two known acronyms whose fix waits for the audio rebuild', () => {
    // home and emptyResults have pre-rendered audio (src/content/falc/falc-audio-manifest.json): changing their text silences the audio until the
    // owner rebuilds it with Piper (scripts/build-falc-audio.mjs). Listed in the 09/12/2026 report; nothing else may appear.
    expect(errors('drafts').map((f) => `${f.id} ${f.rule} ${f.detail}`).sort()).toEqual(['draft:emptyResults acronym APL', 'draft:home acronym CAF']);
  });
  it('interface easy-to-read paragraphs: no error', () => {
    expect(errors('interface')).toEqual([]);
  });
  it('catalogue seed *_falc fields: no more findings than on 09/12/2026 (they wait for a human rewrite and legal review)', () => {
    const cap = { sentence_over_target: 15, acronym: 22, long_sentence: 17, punctuation: 5, readability: 20, percent: 3, passive: 2 };
    for (const [rule, n] of Object.entries(r.counts.seed || {})) expect(n, rule).toBeLessThanOrEqual(cap[rule] ?? 0);
  });
});

describe('translation automatic check — rules', () => {
  const terms = protectedTerms();
  const rulesOf = (lang, fr, v, cat) => checkString({ lang, key: 'x:y', fr, v, cat, terms }).map((f) => f.rule);
  it('missing, empty, identical to French', () => {
    expect(rulesOf('en', 'Votre compte', undefined)).toEqual(['missing']);
    expect(rulesOf('en', 'Votre compte', ' ')).toEqual(['empty']);
    expect(rulesOf('de', 'Choisissez votre commune.', 'Choisissez votre commune.')).toContain('identical_fr');
    expect(rulesOf('de', 'Mon Parcours', 'Mon Parcours')).toEqual(['identical_fr_word']);
  });
  it('placeholders, plural count, markup, links', () => {
    expect(rulesOf('en', 'Bonjour {{name}}', 'Hello {{nom}}')).toContain('placeholders');
    expect(rulesOf('en', '{{count}} lieux', 'places', 'other')).toContain('placeholders');
    expect(rulesOf('ar', '{{count}} lieux', 'مكان واحد', 'one')).not.toContain('placeholders');
    expect(rulesOf('en', 'Lire <0>la notice</0>', 'Read the notice')).toContain('markup');
    expect(rulesOf('en', 'Voir https://www.service-public.fr', 'See the site')).toContain('markup');
    expect(rulesOf('en', 'Exemple : nom@exemple.fr', 'Example: name@example.com')).not.toContain('markup');
  });
  it('official French names are kept (a gloss may be added)', () => {
    expect(rulesOf('en', 'Le Revenu de solidarité active est versé par la Caf.', 'The active solidarity income is paid by the family office.')).toContain('protected_term');
    expect(rulesOf('en', 'Le Revenu de solidarité active est versé par la Caf.', 'The Revenu de solidarité active (RSA) is paid by the Caf.')).not.toContain('protected_term');
    expect(rulesOf('ar', 'Allez au CCAS.', 'اذهب إلى المركز وCCAS.')).not.toContain('protected_term');
    expect(rulesOf('de', 'Allez dans un espace France Services.', 'Gehen Sie in ein France-Services-Büro.')).not.toContain('protected_term');
  });
  it('script, bidi, typography and number formats', () => {
    expect(rulesOf('ar', 'Votre compte est créé.', 'Your account is created.')).toContain('script');
    expect(rulesOf('uk', 'Votre compte est créé.', 'Ваш обліковий запис створено.')).toEqual([]);
    expect(rulesOf('ar', 'Une question ?', 'سؤال?')).toContain('ar_punctuation');
    expect(rulesOf('ar', 'Le {{date}}', '⁨في {{date}}')).toContain('bidi');
    expect(rulesOf('en', 'Appuyez sur « Envoyer ».', 'Press « Send ».')).toContain('quotes');
    expect(rulesOf('de', 'Appuyez sur « Envoyer ».', 'Drücken Sie „Senden“.')).toEqual([]);
    expect(rulesOf('tr', 'Appuyez sur « Envoyer ».', '“Gönder”e basın.')).toEqual([]);
    expect(rulesOf('en', 'Ouvert de 9h à 17h.', 'Open from 9h to 17h.')).toContain('number_format');
    expect(rulesOf('tr', 'Une réduction de 50 %.', '%50 indirim.')).not.toContain('number_format');
    expect(rulesOf('tr', 'Une réduction de 50 %.', '50 % indirim.')).toContain('number_format');
    expect(digitsOf('le 30/11/2026 à 14h30')).toBe(digitsOf('am 30.11.2026 um 14:30'));
  });
});

describe('translation automatic check — all six languages at their post-fix level (09/12/2026)', () => {
  const r = runI18n();
  it('labelled as an automatic check, never as a validated native translation', () => {
    expect(LABEL).toMatch(/^contrôle automatique/);
    expect(LABEL).not.toMatch(/(?<!pas une )traduction native validée/);
    expect(r.keys).toBeGreaterThan(13000);
  });
  it('no error-level finding in any language', () => {
    expect(r.findings.filter((f) => f.severity === 'error').map((f) => `${f.lang} ${f.rule} ${f.key} ${f.detail}`)).toEqual([]);
  });
  it('warnings (for a native speaker to look at) do not grow', () => {
    const cap = {
      en: { length_ratio: 41, identical_fr_word: 274, numbers: 8 },
      tr: { length_ratio: 52, identical_fr_word: 25, numbers: 5 },
      ar: { length_ratio: 41, ar_leading_ltr: 146, numbers: 38, identical_fr_word: 12 },
      de: { length_ratio: 42, identical_fr_word: 75, numbers: 8 },
      uk: { length_ratio: 32, identical_fr_word: 15, numbers: 5 },
    };
    for (const [lang, c] of Object.entries(r.counts)) for (const [rule, n] of Object.entries(c)) expect(n, `${lang} ${rule}`).toBeLessThanOrEqual(cap[lang]?.[rule] ?? 0);
  });
});

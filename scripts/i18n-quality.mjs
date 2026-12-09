#!/usr/bin/env node
/**
 * Translation quality — CONTRÔLE AUTOMATIQUE of the interface strings in the six languages (owner instruction 09/12/2026). It is NOT a « traduction
 * native validée »: no native speaker has reviewed these strings. A program can only find what is detectably wrong (a lost placeholder, French left in,
 * the wrong script, an official French name replaced, a foreign typography); whether a sentence reads right needs a person who speaks the language.
 * Everything runs offline on the repository files: no text is sent to any translation or language-model service.
 *
 * Source: every key of src/ with its French default (scripts/i18n-check.mjs `collectUsed`, French = the canonical text) and the five target bundles
 * src/i18n/locales/<lang>/<ns>.json. Protected terms: data/i18n/terminology.json (official names kept in French) + PROTECTED_EXTRA below.
 *
 * Rules (id — severity):
 *   fr_missing          error  a key without a French default
 *   missing / empty     error  the key (or one plural category of the language) is absent or blank
 *   identical_fr        error  a sentence (2+ words) identical to French although it has words to translate; `identical_fr_word` (one word, or a
 *                              short capitalised label without punctuation — a name such as « Région Grand Est »): warn
 *   placeholders        error  {{name}} / {name} set differs from French; {{count}} lost in a category other than zero/one/two
 *   markup              error  <0>…</0> / <b> tags, **bold**, [links](…), URLs or e-mail addresses differ from French
 *   newlines            warn   number of line breaks differs
 *   numbers             warn   the digits differ from French (times normalised; Arabic-Indic digits read as digits)
 *   length_ratio        warn   length / French length outside the language band (French ≥ 25 characters; not for the zero / one / two plural
 *                              forms, which the French « other » text does not match), BANDS below
 *   protected_term      error  an official French name of the French text (« Revenu de solidarité active », « Caf », « Complémentaire santé solidaire »…)
 *                              is absent from the translation (glosses may be added; the French name stays)
 *   script              error  ar without Arabic letters / uk without Cyrillic letters (French or Latin-only sentence beyond proper nouns), a word mixing
 *                              two scripts, or Arabic / Cyrillic letters in en / tr / de
 *   bidi                error  ar: unbalanced isolate / embedding controls, Arabic-Indic and Western digits mixed; `ar_punctuation` (error): a Latin
 *                              « ? , ; » right after an Arabic word (Arabic uses « ؟ ، ؛ »); `ar_leading_ltr` (warn): the string starts with a Latin
 *                              or digit run (only a risk where the direction is detected automatically)
 *   quotes              error  French « » quotes in en / tr / de, English “ ” pairs in de / uk (de „…“ or »…«, tr “…”, uk «…»); not for the
 *                              versioned legal texts (namespaces legal, legaldraft), which change only through an owner-approved version
 *   number_format       error  French time « 14h30 » / « 14 h » left in another language, French thousands « 1 000 » or decimal comma in en,
 *                              decimal point in de / tr / uk where French had a comma, « 50 % » in tr (Turkish writes « %50 »)
 *
 *   node scripts/i18n-quality.mjs [--json] [--strict] [--lang en,tr]     --strict: exit 1 on any error-level finding
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { TARGET_LANGUAGES } from '../src/i18n/languages.js';
import { collectUsed, loadLocale } from './i18n-check.mjs';
import { isMainModule } from './lib/is-main.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const LABEL = 'contrôle automatique (traduction) — pas une traduction native validée';

export const SEVERITY = Object.freeze({
  fr_missing: 'error', missing: 'error', empty: 'error', identical_fr: 'error', identical_fr_word: 'warn', placeholders: 'error', markup: 'error',
  newlines: 'warn', numbers: 'warn', length_ratio: 'warn', protected_term: 'error', script: 'error', bidi: 'error', ar_punctuation: 'error',
  ar_leading_ltr: 'warn', quotes: 'error', number_format: 'error',
});
/** length of the translation / length of the French, per language (French ≥ 25 characters); outside → `length_ratio` warning */
export const BANDS = Object.freeze({ en: [0.5, 1.6], tr: [0.5, 1.8], ar: [0.4, 1.7], de: [0.6, 2.0], uk: [0.5, 1.9] });
/** official names checked in addition to data/i18n/terminology.json (full names of the benefits the corpus spells out) */
export const PROTECTED_EXTRA = Object.freeze([
  'Revenu de solidarité active', 'Allocation aux adultes handicapés', 'Aide personnalisée au logement', 'Allocation personnalisée d[’\']autonomie',
  'Prestation de compensation du handicap', 'Maison départementale des personnes handicapées', 'Centre communal d[’\']action sociale',
]);
/** identical to French on purpose — the French source itself is written in English words (« req », « tokens », « Buffers ») */
export const ACCEPTED_IDENTICAL = new Set(['en:admin:ai_metrics.last_24h_value', 'en:pro:services.buffers_line']);
/** terminology entries that are common nouns, not names (a translation may translate them) */
const NOT_NAMES = new Set(['titre de séjour', 'préfecture', 'Cerfa', 'prime d’activité', 'Assurance maladie']);

/** protected terms: [label, RegExp] — matched case-sensitively for acronyms, case-insensitively for full names */
export function protectedTerms(file = path.join(ROOT, 'data', 'i18n', 'terminology.json')) {
  const t = JSON.parse(fs.readFileSync(file, 'utf8'));
  const out = [];
  for (const x of t.terms) {
    if (NOT_NAMES.has(x.fr)) continue;
    const src = (x.match || x.fr.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).replace(/\[’'\]|\['’\]|[’']/g, '[’\']').replace(/ /g, '[ -]');
    const acronym = /^[\p{Lu}\d’' -]+$/u.test(x.fr) || /^\p{Lu}+\|/u.test(src);
    out.push([x.fr, new RegExp(`(?<![\\p{Script=Latin}\\d])(?:${src})(?![\\p{Script=Latin}\\d])`, acronym ? 'u' : 'iu')]);
  }
  for (const s of PROTECTED_EXTRA) out.push([s.replace(/\[[^\]]*\]/g, '’'), new RegExp(`(?<![\\p{Script=Latin}])${s.replace(/ /g, '[ -]')}(?![\\p{Script=Latin}])`, 'iu')]);
  return out;
}

const PH2 = /\{\{\s*([\w.]+)\s*(?:,[^}]*)?\}\}/g;
const PH1 = /(?<!\{)\{\s*([\w.]+)\s*\}(?!\})/g;
const names = (re, s) => [...String(s).matchAll(re)].map((m) => m[1]).sort();
const tagsOf = (s) => [...String(s).matchAll(/<\/?(\d+|[a-z]+)\s*\/?>/g)].map((m) => m[0].replace(/\s/g, '')).sort().join('');
const URL_RE = /https?:\/\/[^\s)»"<]+|[\w.+-]+@[\w-]+\.[\w.]+/g;
/** web addresses with a real host (an address is compared by number: a localised example « name@example.de » is fine, a lost link is not) */
const urls = (s) => String((String(s).match(/https?:\/\/[\w-]+(?:\.[\w-]+)+[^\s)»"<]*/g) || []).length);
const md = (s) => [(String(s).match(/\*\*/g) || []).length, (String(s).match(/\]\(/g) || []).length, (String(s).match(/`/g) || []).length].join(',');
const westernDigits = (s) => String(s).replace(/[\u0660-\u0669]/g, (d) => String(d.charCodeAt(0) - 0x0660)).replace(/[\u06f0-\u06f9]/g, (d) => String(d.charCodeAt(0) - 0x06f0));
const dates = (s) => String(s).replace(/(?<!\d)(\d{1,2})[./](\d{1,2})[./](\d{2,4})(?!\d)/g, '$1 $2 $3');
const times = (s) => String(s).replace(/(?<!\d)0?(\d{1,2})\s*[h:.]\s*(\d{2})(?!\d)/g, (_, h, m) => (m === '00' ? h : `${h}${m}`)).replace(/(?<!\d)0?(\d{1,2})\s*h(?![\p{L}\d])/gu, '$1');
export const digitsOf = (s) => (times(dates(westernDigits(String(s).replace(PH2, ' ').replace(PH1, ' ').replace(/<\/?\d+>/g, ' ')))).match(/\d+(?:[\u00a0\u202f ,.]\d{3}(?!\d))*(?:[.,]\d+)*/g) || []).map((x) => x.replace(/\D/g, '').replace(/^0+(?=\d)/, '')).sort().join(',');
/** the words of a string that a translator has to translate (placeholders, markup, URLs, protected names, numbers removed) */
const translatable = (s, terms) => {
  let x = String(s).replace(PH2, ' ').replace(PH1, ' ').replace(/<\/?[^>]+>/g, ' ').replace(URL_RE, ' ');
  for (const [, re] of terms) x = x.replace(new RegExp(re.source, `${re.flags}g`), ' ');
  return (x.match(/\p{L}[\p{L}’'-]*/gu) || []).filter((w) => w.length > 1 && !/^\p{Lu}[\p{Lu}\d]+$/u.test(w));
};
const ARABIC = /\p{Script=Arabic}/u; const CYRILLIC = /\p{Script=Cyrillic}/u; const LATIN = /\p{Script=Latin}/u;

/** findings for one string @param {{ lang: string, key: string, fr: string, v: unknown, cat: string, terms: [string, RegExp][] }} p */
export function checkString({ lang, key, fr, v, cat = 'other', terms }) {
  const out = [];
  const add = (rule, detail = '') => out.push({ lang, key, rule, severity: SEVERITY[rule], detail });
  if (typeof v !== 'string') { add('missing'); return out; }
  if (!v.trim()) { add('empty'); return out; }
  const words = translatable(fr, terms);
  // a short capitalised label without sentence punctuation is a name (« Région Grand Est », « Mon Parcours »): warn only
  const nameLike = /^\p{Lu}/u.test(fr.trim()) && words.length <= 4 && !/[.:?!;,]/.test(fr);
  if (v === fr && words.length && !ACCEPTED_IDENTICAL.has(`${lang}:${key}`)) add(words.length >= 2 && !nameLike ? 'identical_fr' : 'identical_fr_word', fr.slice(0, 80));
  const p2f = names(PH2, fr); const p2v = names(PH2, v);
  const strip = (a) => a.filter((n) => n !== 'count').join(',');
  if (strip(p2f) !== strip(p2v) || names(PH1, fr).join(',') !== names(PH1, v).join(',')) add('placeholders', `${p2f.join(',')} → ${p2v.join(',')}`);
  else if (p2f.includes('count') && !p2v.includes('count') && !['zero', 'one', 'two'].includes(cat)) add('placeholders', 'count lost');
  if (tagsOf(fr) !== tagsOf(v) || urls(fr) !== urls(v) || md(fr) !== md(v)) add('markup', [tagsOf(fr) !== tagsOf(v) && 'tags', urls(fr) !== urls(v) && 'urls', md(fr) !== md(v) && 'markdown'].filter(Boolean).join('+'));
  if ((fr.match(/\n/g) || []).length !== (v.match(/\n/g) || []).length) add('newlines');
  if (digitsOf(fr) !== digitsOf(v)) add('numbers', `${digitsOf(fr)} → ${digitsOf(v)}`);
  if (fr.length >= 25 && !['zero', 'one', 'two'].includes(cat)) {
    const r = v.length / fr.length; const [lo, hi] = BANDS[lang] || [0.4, 2.5];
    if (r < lo || r > hi) add('length_ratio', r.toFixed(2));
  }
  for (const [label, re] of terms) if (re.test(fr) && !re.test(v)) add('protected_term', label);
  // scripts
  const letters = v.replace(PH2, ' ').replace(PH1, ' ').replace(/<\/?[^>]+>/g, ' ').replace(URL_RE, ' ').match(/\p{L}/gu) || [];
  // Arabic attaches « و » (and), « ب / ل » (with / for) and « ال » to the next word, a Latin name included (« وCCAS »): that is spelling, not a broken word
  const mixed = (v.match(/\p{L}+/gu) || []).map((w) => w.replace(/^[وفبل]?(?:ال)?ـ?(?=\p{Script=Latin})/u, '')).filter((w) => LATIN.test(w) && (ARABIC.test(w) || CYRILLIC.test(w)));
  if (mixed.length) add('script', `mixed-script word: ${mixed.slice(0, 3).join(', ')}`);
  if (lang === 'ar' || lang === 'uk') {
    const own = lang === 'ar' ? ARABIC : CYRILLIC;
    // no letter of the language: an error unless the string is a name kept as it is (identical to French and name-like, or a single Latin word / brand)
    const latinWords = (v.replace(PH2, ' ').match(/\p{Script=Latin}[\p{L}’'-]*/gu) || []);
    if (words.length && letters.length && !letters.some((c) => own.test(c)) && !(v === fr && nameLike) && latinWords.filter((w) => /^\p{Ll}/u.test(w)).length >= 1) add('script', `no ${lang === 'ar' ? 'Arabic' : 'Cyrillic'} letter`);
    else if (words.length) {
      // a Latin-only sentence that is not a proper noun list: 3+ Latin words, at least two of them lower-case (French or English left in). Not counted:
      // placeholders, markup, identifiers (« aides={{aides}} »), examples in parentheses or quotes, a capitalised name copied from the French text
      const t = v.replace(PH2, ' ').replace(/<\/?[^>]+>/g, ' ').replace(/\S*=\S*/g, ' ').replace(/\([^)]*\)|«[^»]*»|"[^"]*"/g, ' ');
      for (const s of t.split(/(?<=[.!?؟:])\s+|\n/)) {
        const bare = s.trim().replace(/[\s.:،,]+$/u, '');
        if (own.test(s) || (/^\p{Lu}/u.test(bare) && fr.replace(/’/g, '\'').includes(bare.replace(/’/g, '\'')))) continue;
        const lw = (s.match(/\p{Script=Latin}[\p{L}’'-]*/gu) || []);
        if (lw.length >= 3 && lw.filter((w) => /^\p{Ll}/u.test(w)).length >= 2 && !/https?:\/\/|@/.test(s)) { add('script', `Latin sentence: ${s.slice(0, 60)}`); break; }
      }
    }
  } else if (letters.some((c) => ARABIC.test(c) || CYRILLIC.test(c)) && !(ARABIC.test(fr) || CYRILLIC.test(fr))) add('script', 'Arabic / Cyrillic letters');
  if (lang === 'ar') {
    const opens = (v.match(/[\u2066\u2067\u2068]/g) || []).length; const closes = (v.match(/\u2069/g) || []).length;
    const emb = (v.match(/[\u202a-\u202e]/g) || []).length; const pdf = (v.match(/\u202c/g) || []).length;
    if (opens !== closes || emb - pdf !== pdf) add('bidi', 'unbalanced isolate / embedding');
    if (/[\u0660-\u0669\u06f0-\u06f9]/.test(v) && /[0-9]/.test(v.replace(PH2, ' ').replace(/<\/?\d+>/g, ' '))) add('bidi', 'Arabic-Indic and Western digits mixed');
    if (/\p{Script=Arabic}[\u064b-\u0652]*\s?[?,;]/u.test(v)) add('ar_punctuation', (v.match(/\p{Script=Arabic}[\u064b-\u0652]*\s?[?,;]/u) || [''])[0]);
    const lead = v.replace(/^[\s\u200e\u200f«"(]+/, '');
    if (/^(?:[0-9]|\p{Script=Latin})/u.test(lead) && ARABIC.test(v)) add('ar_leading_ltr');
  }
  // legal texts (namespaces legal, legaldraft) change only through a new owner-approved version (src/config/legal-drafts.js): their typography is listed
  // in the 09/12/2026 report, not checked here
  const legal = /^(legal|legaldraft):/.test(key);
  if (!legal && ['en', 'tr', 'de'].includes(lang) && /«|»/.test(v) && !(lang === 'de' && /»[^«»]+«/.test(v))) add('quotes', '« »');
  if (!legal && (lang === 'de' || lang === 'uk') && /“[^”„«»]*”/.test(v)) add('quotes', '“ ”');
  const plain = v.replace(PH2, ' ').replace(PH1, ' ');
  // a French clock time (« 14h30 », « 9 h 15 », « de 9h à 17h ») — a duration « 24 h » is a unit symbol, not flagged
  if (/(?<![\p{L}\d])\d{1,2}\s?h\s?\d{2}(?!\d)|(?<![\p{L}\d])\d{1,2}\s?h\s?(?:-|–|à|to|bis|до|ile|-)\s?\d{1,2}\s?h(?![\p{L}])/u.test(plain)) add('number_format', 'French time « h »');
  if (lang === 'en' && /\d[\u00a0\u202f ]\d{3}(?!\d)/.test(plain) && !/\d{4}[\u00a0\u202f ]\d{3}/.test(plain)) add('number_format', 'French thousands separator');
  if (lang === 'en' && /(?<![\d.,])\d{1,3},\d{1,2}(?!\d)/.test(plain) && /\d,\d/.test(fr)) add('number_format', 'decimal comma');
  if (['de', 'tr', 'uk'].includes(lang) && /(?<![\d.])\d+\.\d{1,2}(?![\d.])/.test(plain) && /\d,\d{1,2}(?!\d)/.test(fr)) add('number_format', 'decimal point');
  if (lang === 'tr' && /\d\s?%/.test(plain)) add('number_format', 'percent after number');
  return out;
}

/** the whole run @param {{ languages?: string[], srcDir?: string, localesDir?: string }} [opts] */
export function run({ languages = TARGET_LANGUAGES, srcDir = undefined, localesDir = undefined } = {}) {
  const { used, noDefault } = collectUsed({ srcDir });
  const terms = protectedTerms();
  const findings = noDefault.map((k) => ({ lang: 'fr', key: k, rule: 'fr_missing', severity: 'error', detail: '' }));
  let strings = 0;
  for (const lang of languages) {
    const res = loadLocale(lang, localesDir);
    const cats = new Intl.PluralRules(lang).resolvedOptions().pluralCategories;
    for (const k of used.values()) {
      const bundle = res[k.ns] || {};
      const wanted = k.plural ? cats.map((c) => [`${k.id}_${c}`, c]) : [[k.id, '']];
      for (const [id, cat] of wanted) {
        const fr = k.defaults[cat] ?? k.defaults.other ?? k.defaults[''] ?? Object.values(k.defaults)[0] ?? '';
        strings += 1;
        findings.push(...checkString({ lang, key: `${k.ns}:${id}`, fr, v: bundle[id], cat: cat || 'other', terms }));
      }
    }
  }
  const counts = {};
  for (const f of findings) { counts[f.lang] ||= {}; counts[f.lang][f.rule] = (counts[f.lang][f.rule] || 0) + 1; }
  return { label: LABEL, keys: used.size, strings, findings, counts, errors: findings.filter((f) => f.severity === 'error').length };
}

if (isMainModule(import.meta.url)) {
  const langArg = process.argv.includes('--lang') ? process.argv[process.argv.indexOf('--lang') + 1].split(',') : undefined;
  const r = run({ languages: langArg });
  if (process.argv.includes('--json')) console.log(JSON.stringify(r, null, 1));
  else {
    console.log(`I18N_QUALITY (${r.label}) keys=${r.keys} strings=${r.strings} errors=${r.errors} warnings=${r.findings.length - r.errors}`);
    for (const [l, c] of Object.entries(r.counts)) console.log(`  ${l}: ${Object.entries(c).sort().map(([k, v]) => `${k} ${v}`).join(', ')}`);
    if (process.argv.includes('--list')) for (const f of r.findings) console.log(`  ${f.severity === 'error' ? 'ERROR' : 'warn '} ${f.lang} ${f.rule.padEnd(16)} ${f.key} ${f.detail}`);
  }
  process.exit(process.argv.includes('--strict') && r.errors ? 1 : 0);
}

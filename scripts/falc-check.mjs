#!/usr/bin/env node
/**
 * FALC readability — CONTRÔLE AUTOMATIQUE of the French easy-to-read texts (owner instruction 09/12/2026). It is NOT a « relecture FALC »: the first
 * FALC rule (people with an intellectual disability write and/or proofread the text) can only be met by a human review with readers
 * (docs/falc/KIT_TEST_LECTEURS_FALC.md). This script only measures the rules that a program can measure, and flags what a relecteur should look at.
 *
 * Guideline sources (cited, rules paraphrased — no text copied):
 *   - Unapei, « Les règles du FALC », https://falc.unapei.org/quest-ce-que-le-falc/les-regles-du-falc/ — read live on 09/12/2026: short and simple
 *     sentences, easy words, a difficult word explained, one sentence per line, everyday examples, left-aligned text (the page itself points to the
 *     full guide for the detailed rules).
 *   - Inclusion Europe, « L'information pour tous — Règles européennes pour une information facile à lire et à comprendre » (2009),
 *     https://www.inclusion-europe.eu/wp-content/uploads/2017/06/FR_Information_for_all.pdf, listed on https://www.inclusion-europe.eu/easy-to-read-standards-guidelines/
 *     (page read live on 09/12/2026). The PDF was downloaded but its text layer could not be extracted offline (no PDF text tool on this machine);
 *     the rules below that come from it (digits not words, no percentages or big numbers, no Roman numerals, abbreviations explained, positive
 *     sentences, active voice, no italics, no text in capitals, avoid parentheses / semicolons and special characters, one idea per sentence) are
 *     the published rules as commonly summarised, NOT re-read on 09/12/2026 — to confirm against the PDF by a person.
 *
 * Rules (rule id — severity):
 *   long_sentence      error   > 20 words in a sentence (target ≤ 15: `sentence_over_target`, warn)
 *   subordinates       warn    more than one subordinate conjunction / relative pronoun in a sentence (one idea per sentence, heuristic)
 *   acronym            error   an acronym (corpus list below) used without its explanation in the same text (« X, c'est … », « X veut dire … »,
 *                              or the full name written in the text); an UNKNOWN capitalised acronym is reported as `acronym_unknown`
 *   percent            error   a percentage (« % », « pour cent »)
 *   big_number         error   a number of 10 000 or more; `number_words`: a number written in words (deux … milliard), warn
 *   double_negation    error   two negations in one sentence (« ne … pas » counts once, « sans » counts only with another negation)
 *   passive            error   « est/sont/a été/… + participe passé … par » (passive voice with an agent, heuristic)
 *   punctuation        error   parentheses or a semicolon
 *   roman              error   a Roman numeral
 *   emphasis           error   italics (markdown *x* / _x_, <i>, <em>) or a word of 4+ letters in capitals that is not a known acronym
 *   readability        error   Kandel-Moles score (French Flesch adaptation, scripts/falc-readability.mjs) < 70 for a text of ≥ 20 words
 *
 * Corpus: the simplified page drafts (src/content/falc/citizenPages.fr.js), the interface « FALC » paragraphs (keys *.falc.N / *.falcN / *.falc_N in
 * src/, French defaults), and the `*_falc` columns of the catalogue seed files (data/*-alsace.csv, data/exemples/*.json).
 *
 *   node scripts/falc-check.mjs [--json] [--strict]     --strict: exit 1 on any error-level finding (default: exit 0, report only)
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { FALC_PAGE_DRAFTS } from '../src/content/falc/citizenPages.fr.js';
import { kandelMoles, wordsOf } from './falc-readability.mjs';
import { collectUsed } from './i18n-check.mjs';
import { isMainModule } from './lib/is-main.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

export const THRESHOLDS = Object.freeze({ targetWords: 15, maxWords: 20, maxSubordinates: 1, minScore: 70, minWordsForScore: 20, bigNumber: 10000 });
export const SEVERITY = Object.freeze({
  long_sentence: 'error', sentence_over_target: 'warn', subordinates: 'warn', acronym: 'error', acronym_unknown: 'warn', percent: 'error',
  big_number: 'error', number_words: 'warn', double_negation: 'error', passive: 'error', punctuation: 'error', roman: 'error', emphasis: 'error',
  readability: 'error',
});

/** acronyms of the corpus and what they stand for (an acronym is explained when one of these forms, or « SIGLE, c'est » / « SIGLE veut dire », is in the text) */
export const ACRONYMS = Object.freeze({
  CAF: ['caisse d’allocations familiales', 'caisse d\'allocations familiales'], CPAM: ['caisse primaire d’assurance maladie', 'caisse primaire d\'assurance maladie'],
  CCAS: ['centre communal d’action sociale', 'service social de la mairie'], RSA: ['revenu de solidarité active'], APA: ['allocation personnalisée d’autonomie', 'allocation personnalisée d\'autonomie'],
  MDPH: ['maison départementale des personnes handicapées'], APL: ['aide personnalisée au logement'], ALS: ['allocation de logement sociale'],
  ALF: ['allocation de logement familiale'], AAH: ['allocation aux adultes handicapés'], AEEH: ['allocation d’éducation de l’enfant handicapé', 'allocation d\'éducation de l\'enfant handicapé'],
  PCH: ['prestation de compensation du handicap'], CSS: ['complémentaire santé solidaire'], C2S: ['complémentaire santé solidaire'], FSL: ['fonds de solidarité pour le logement'],
  FAJ: ['fonds d’aide aux jeunes', 'fonds d\'aide aux jeunes'], MSA: ['mutualité sociale agricole'], CDAPH: ['commission des droits et de l’autonomie', 'commission des droits pour l\'autonomie'],
  CIDFF: ['centre d’information sur les droits des femmes', 'centre d\'information sur les droits des femmes'], HLM: ['habitation à loyer modéré', 'loyer modéré'],
  TER: ['train express régional'], CNI: ['carte nationale d’identité', 'carte nationale d\'identité'], ADIE: ['association pour le droit à l’initiative économique'],
  ADA: ['accesdirectaide'], RGPD: ['règlement général sur la protection des données'], SMS: ['message', 'texto'], PDF: ['fichier'],
});
/** capitalised words that are names, not acronyms to explain */
const NOT_ACRONYMS = new Set(['FALC', 'iOS']);

const SUBORDINATORS = /(?<![\p{L}])(qui|que|qu['’]|dont|où|lorsque|lorsqu['’]|quand|si|s['’]il|s['’]ils|parce que|parce qu['’]|puisque|puisqu['’]|bien que|afin que|afin qu['’]|pour que|pour qu['’]|alors que|tandis que|même si|quoique|sauf si)(?![\p{L}])/giu;
const NUMBER_WORDS = /(?<![\p{L}])(deux|trois|quatre|cinq|six|sept|huit|neuf|dix|onze|douze|quinze|vingt|trente|quarante|cinquante|soixante|cent|cents|mille|million|millions|milliard|milliards)(?![\p{L}-])/giu;
const NEGATORS = /(?<![\p{L}])(pas|jamais|rien|aucun|aucune|nul|nulle|sans|ni|non|plus(?= (?:de|d['’]|le|la|les|personne|rien|jamais)\b)|(?<!(?:la|une|cette|chaque|toute|de|à) )personne(?= ne\b))(?![\p{L}])/giu;
const PASSIVE = /(?<![\p{L}])(est|sont|a été|ont été|été|sera|seront|était|étaient|soit|soient|être)\s+(?:\p{L}+ment\s+|pas\s+|bien\s+|déjà\s+)?\p{L}+(é|ée|és|ées|is|ise|ises|it|ite|ites|ts|te|tes|u|ue|us|ues)(?![\p{L}])[^.!?]*?(?<![\p{L}])par(?![\p{L}])/iu;
const ROMAN = /(?<![\p{L}\d])(?=[MDCLXVI]{2,}(?:e|er|ème)?(?![\p{L}\d]))M{0,3}(CM|CD|D?C{0,3})(XC|XL|L?X{0,3})(IX|IV|V?I{0,3})(e|er|ème)?(?![\p{L}\d])/u;
const strip = (s) => String(s).replace(/<\/?\d+>/g, '').replace(/\{\{[^}]*\}\}/g, 'X');

/** sentences of a text: one per line, then split on . ! ? (and « : » followed by a capital is kept inside the sentence) @param {string} text */
export const sentencesOf = (text) => String(text).split(/\n+/).flatMap((l) => l.split(/(?<=[.!?])\s+(?=[\p{Lu}«0-9])/u)).map((s) => s.trim()).filter((s) => wordsOf(s).length);

/** findings for one text unit @param {{ id: string, source: string, text: string }} unit */
export function checkUnit(unit) {
  const text = strip(unit.text);
  const findings = [];
  const add = (rule, detail, sentence = '') => findings.push({ id: unit.id, source: unit.source, rule, severity: SEVERITY[rule], detail, sentence });
  const sentences = sentencesOf(text);
  const lower = text.toLowerCase();
  const explained = new Set();
  for (const s of sentences) {
    const n = wordsOf(s).length;
    if (n > THRESHOLDS.maxWords) add('long_sentence', `${n} words`, s);
    else if (n > THRESHOLDS.targetWords) add('sentence_over_target', `${n} words`, s);
    const subs = (s.match(SUBORDINATORS) || []).length;
    if (subs > THRESHOLDS.maxSubordinates) add('subordinates', `${subs} subordinators`, s);
    if (/%|pour ?cent(?![\p{L}])/iu.test(s)) add('percent', 'percentage', s);
    const nums = (s.match(/\d[\d   .]*\d|\d/g) || []).map((x) => Number(x.replace(/[^\d]/g, ''))).filter((x) => x >= THRESHOLDS.bigNumber && !/\b(19|20)\d{2}\b/.test(String(x)));
    if (nums.length) add('big_number', nums.join(', '), s);
    const nw = (s.match(NUMBER_WORDS) || []).filter((w) => !/^(cent|cents)$/i.test(w) || /\d|euros?/i.test(s));
    if (nw.length) add('number_words', nw.join(', '), s);
    // « ne … pas » counts once; « ni … ni » is one construction; « sans » alone (even twice) is not a double negation — it is when combined with another
    const neg = [...new Set((s.match(NEGATORS) || []).map((w) => w.toLowerCase()))];
    const core = neg.filter((w) => w !== 'sans');
    if (core.length >= 2 || (core.length && neg.includes('sans'))) add('double_negation', neg.join(' + '), s);
    if (PASSIVE.test(s)) add('passive', 'passive with « par »', s);
    if (/[();]/.test(s)) add('punctuation', [...new Set(s.match(/[();]/g))].join(' '), s);
    const roman = s.match(ROMAN);
    if (roman && !ACRONYMS[roman[0]]) add('roman', roman[0], s);
    if (/<\/?(i|em)>|(?<![\p{L}*])\*[^*\s][^*]*\*(?!\*)|(?<![\p{L}_])_[^_\s][^_]*_(?![\p{L}_])/u.test(s)) add('emphasis', 'italics', s);
    for (const w of s.match(/(?<![\p{L}])\p{Lu}{4,}(?![\p{L}])/gu) || []) if (!ACRONYMS[w] && !NOT_ACRONYMS.has(w) && !/^\p{Lu}{2,6}$/u.test(w)) add('emphasis', `capitals: ${w}`, s);
    // acronyms: explained at first use (anywhere earlier in the same text, or in this sentence)
    for (const m of s.matchAll(/(?<![\p{L}\d])(\p{Lu}[\p{Lu}\d]{1,6}|Caf|Apa|Adie)(?![\p{L}\d])/gu)) {
      const a = m[1].toUpperCase();
      if (NOT_ACRONYMS.has(m[1]) || explained.has(a) || ROMAN.test(m[1]) && !ACRONYMS[a]) continue;
      if (!ACRONYMS[a]) { if (/^\p{Lu}{2,}$/u.test(m[1]) || /\d/.test(m[1])) add('acronym_unknown', m[1], s); explained.add(a); continue; }
      const def = new RegExp(`(?<![\\p{L}])${m[1]}(?![\\p{L}])\\s*(,\\s*c['’]est|veut dire|signifie|:)`, 'iu');
      if (ACRONYMS[a].some((full) => lower.includes(full)) || def.test(text)) { explained.add(a); continue; }
      add('acronym', m[1], s); explained.add(a);
    }
  }
  const words = sentences.flatMap(wordsOf).length;
  if (words >= THRESHOLDS.minWordsForScore) {
    const score = kandelMoles(sentences);
    if (score !== null && score < THRESHOLDS.minScore) add('readability', `Kandel-Moles ${score.toFixed(1)} < ${THRESHOLDS.minScore}`);
  }
  return findings;
}

/** the text units of the corpus @returns {{ id: string, source: string, text: string }[]} */
export function corpus({ root = ROOT } = {}) {
  const units = [];
  for (const d of Object.values(FALC_PAGE_DRAFTS)) {
    units.push({ id: `draft:${d.id}`, source: 'drafts', text: [d.title, ...d.blocks.flatMap((b) => [b.heading, ...b.lines]), ...Object.entries(d.glossary || {}).map(([k, v]) => `${k} : ${v}`)].join('\n') });
  }
  // interface FALC paragraphs, grouped per paragraph family (an acronym explained in paragraph 1 is explained for paragraph 3)
  const groups = new Map();
  for (const k of collectUsed().used.values()) {
    const m = k.id.match(/^(.*?falc)[._]?(\d+)$/);
    if (!m || !k.defaults['']) continue;
    const g = `${k.ns}:${m[1]}`;
    if (!groups.has(g)) groups.set(g, []);
    groups.get(g).push([Number(m[2]), k.defaults['']]);
  }
  for (const [g, lines] of groups) units.push({ id: `ui:${g}`, source: 'interface', text: lines.sort((a, b) => a[0] - b[0]).map((x) => x[1]).join('\n') });
  for (const f of fs.readdirSync(path.join(root, 'data')).filter((x) => /-alsace\.csv$/.test(x)).sort()) {
    const rows = parseCsv(fs.readFileSync(path.join(root, 'data', f), 'utf8'));
    const head = rows.shift() || [];
    const cols = head.map((h, i) => [h, i]).filter(([h]) => /_falc$/.test(h));
    const slug = head.indexOf('slug') >= 0 ? head.indexOf('slug') : 0;
    rows.forEach((r, n) => { for (const [h, i] of cols) if (r[i]?.trim()) units.push({ id: `seed:${f}:${r[slug] || n + 1}:${h}`, source: 'seed', text: r[i] }); });
  }
  const ex = path.join(root, 'data', 'exemples');
  if (fs.existsSync(ex)) for (const f of fs.readdirSync(ex).filter((x) => x.endsWith('.json')).sort()) {
    const j = JSON.parse(fs.readFileSync(path.join(ex, f), 'utf8'));
    for (const [k, v] of Object.entries(j)) if (/_falc$/.test(k) && typeof v === 'string' && v.trim()) units.push({ id: `seed:exemples/${f}:${k}`, source: 'seed', text: v });
  }
  return units;
}

/** minimal RFC 4180 CSV parser (quoted fields, doubled quotes, newlines inside quotes) @param {string} s */
export function parseCsv(s) {
  const rows = []; let row = []; let f = ''; let q = false;
  for (let i = 0; i < s.length; i += 1) {
    const c = s[i];
    if (q) { if (c === '"' && s[i + 1] === '"') { f += '"'; i += 1; } else if (c === '"') q = false; else f += c; continue; }
    if (c === '"') q = true; else if (c === ',') { row.push(f); f = ''; } else if (c === '\n' || c === '\r') { if (c === '\r' && s[i + 1] === '\n') i += 1; row.push(f); rows.push(row); row = []; f = ''; } else f += c;
  }
  if (f || row.length) { row.push(f); rows.push(row); }
  return rows.filter((r) => r.some((x) => x !== ''));
}

/** the whole run @returns {{ label: string, units: number, findings: object[], counts: Record<string, Record<string, number>>, errors: number }} */
export function run(opts = {}) {
  const units = corpus(opts);
  const findings = units.flatMap(checkUnit);
  const counts = {};
  for (const f of findings) { counts[f.source] ||= {}; counts[f.source][f.rule] = (counts[f.source][f.rule] || 0) + 1; }
  const perSource = Object.fromEntries(['drafts', 'interface', 'seed'].map((s) => [s, units.filter((u) => u.source === s).length]));
  return { label: 'contrôle automatique (FALC, heuristique) — pas une relecture FALC', units: units.length, perSource, findings, counts, errors: findings.filter((f) => f.severity === 'error').length };
}

if (isMainModule(import.meta.url)) {
  const r = run();
  if (process.argv.includes('--json')) console.log(JSON.stringify(r, null, 1));
  else {
    console.log(`FALC_CHECK (${r.label}) units=${r.units} ${JSON.stringify(r.perSource)} errors=${r.errors} warnings=${r.findings.length - r.errors}`);
    for (const [s, c] of Object.entries(r.counts)) console.log(`  ${s}: ${Object.entries(c).map(([k, v]) => `${k} ${v}`).join(', ')}`);
    for (const f of r.findings) console.log(`  ${f.severity === 'error' ? 'ERROR' : 'warn '} ${f.rule.padEnd(20)} ${f.id} — ${f.detail}${f.sentence ? ` — « ${f.sentence} »` : ''}`);
  }
  process.exit(process.argv.includes('--strict') && r.errors ? 1 : 0);
}

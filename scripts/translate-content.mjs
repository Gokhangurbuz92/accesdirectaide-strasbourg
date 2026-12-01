#!/usr/bin/env node
/**
 * R32 — editorial translation of the verified PUBLIC content (run on the publisher's machine, with a local engine; never in production).
 *
 *   node scripts/translate-content.mjs --engine translategemma:4b [--back translategemma:4b] [--langs en,tr,ar,de,uk]
 *        [--kinds aide,demarche,guide,actualite,dispositif] [--slug <slug>] [--base https://www.accesdirectaide.fr] [--report <file.json>]
 *   node scripts/translate-content.mjs --status [--base …]        the queue: missing / outdated / withdrawn translations, nothing translated
 *
 * Reads only what the public API publishes (so only verified, visible records — the D-5 rule applies before anything is translated). For each
 * record and language: the French fields of api/lib/contentTranslation.js FIELDS are cut into units, official names are protected, each unit is
 * translated and translated back into French, every field is checked (checkField) and gets a status; the result is written to
 * data/translations/<kind>/<slug>.json with the SHA-256 of the French source. A record whose French text has not changed and whose translation
 * was made by the same engine and checks version is skipped. Translations of records no longer published are deleted (--status lists them).
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { FIELDS, KINDS, SCHEMA, checkField, fieldStatus, protect, recordStatus, restore, sourceFields, sourceHash, unitsOf } from '../api/lib/contentTranslation.js';
import { Engine } from './lib/translation-engines.mjs';
import { isMainModule } from './lib/is-main.mjs';

export const CHECKS_VERSION = 'r33-repair-1';   // 2: lower-case acronyms and MSA protected, more uncertainty phrasings; 3: mixed-script words; r33: per-sentence repair attempts
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT = path.join(ROOT, 'data', 'translations');
const LIST = { aide: 'aides?limit=50', demarche: 'demarches?limit=50', guide: 'guides', actualite: 'actualites?limit=50', dispositif: 'dispositifs' };
const DETAIL = { aide: 'aides/', demarche: 'demarches/', guide: 'guides/', actualite: 'actualites/', dispositif: 'dispositifs/' };

const arg = (n, d = null) => { const i = process.argv.indexOf(`--${n}`); return i > 0 && process.argv[i + 1] && !process.argv[i + 1].startsWith('--') ? process.argv[i + 1] : d; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function getJson(base, p) {
  for (let attempt = 0; attempt < 5; attempt += 1) {
    const r = await fetch(`${base}/api/${p}`);
    if (r.status === 429) { await sleep(65000); continue; }   // the public read API is rate-limited per address
    if (!r.ok) throw new Error(`${p}: HTTP ${r.status}`);
    return r.json();
  }
  throw new Error(`${p}: rate-limited`);
}

/** the published records of a kind, in full (detail payloads) */
export async function publishedRecords(base, kind) {
  const list = await getJson(base, LIST[kind]);
  const items = Array.isArray(list) ? list : list.items || [];
  const out = [];
  for (const it of items) { await sleep(700); const d = await getJson(base, DETAIL[kind] + encodeURIComponent(it.slug)); out.push(Array.isArray(d) ? d.find((x) => x?.slug === it.slug) || it : d.item && typeof d.item === 'object' ? d.item : d); }   // the dispositifs detail route answers with an array
  return out.filter((r) => translatable(kind, r));
}

/** B18: a verbatim news item (CNIL, Défenseur des droits) is never translated — its words are shown as the publisher wrote them, in French */
export const translatable = (kind, record) => !(kind === 'actualite' && (record?.verbatim || record?.news?.lane === 'V'));

const fileOf = (kind, slug) => path.join(OUT, kind, `${slug}.json`);
const readFile = (f) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return null; } };

/** translates one field into one language @returns {Promise<{ text: any, status: string, checks: any }>} */
const REPAIR_ATTEMPTS = 2;
const UNIT_CHECKS = new Set(['numbers', 'names', 'links', 'entitlement', 'script']);
export const repaired = { count: 0 };
/** an engine refusal of ONE unit (degenerate repetition, or a server error left after the engine's own retries) — not a missing engine or network */
export const isUnitRefusal = (e) => /token repeat limit|answered 5\d\d/.test(String(e?.message || ''));
export async function translateField(engine, back, lang, kind, field, value, previous) {
  const risk = FIELDS[kind][field];
  const { units, rebuild } = unitsOf(value);
  if (!units.length) return { text: value ?? null, status: 'auto_checked', checks: { critical: [], warnings: [], roundtrip: null, units: 0 } };
  const glossed = new Set(); const targets = []; const backs = []; const missing = []; let engineFailed = 0;
  for (const u of units) {
    const p = protect(u);
    // R33 targeted repair: a sentence failing a deterministic check (numbers, names, links, entitlement, script) is retried at most twice with an
    // explicit instruction; the first attempt that passes is kept, otherwise the first one (the field is then withheld by the same checks as before)
    let r = null;
    for (let attempt = 0; attempt <= REPAIR_ATTEMPTS; attempt += 1) {
      const g = new Set(glossed);
      // R34: the engine can refuse a unit (Ollama « token repeat limit reached » on a short sentence, every time at temperature 0): that attempt failed;
      // the repair attempts change seed and instruction. Any other error still stops the run.
      let out;
      try { out = await engine.translate('fr', lang, p.text, attempt); } catch (e) { if (!isUnitRefusal(e)) throw e; continue; }
      const cand = restore(out, p.slots, lang, g);
      const bad = checkField({ lang, risk, source: u, target: cand.text, missing: cand.missing }).critical.filter((c) => UNIT_CHECKS.has(c));
      if (!r) r = { ...cand, glossed: g };
      if (!bad.length) { r = { ...cand, glossed: g }; if (attempt) repaired.count += 1; break; }
    }
    // every attempt refused: the French unit keeps its place (no silent gap) and the field is WITHHELD below, so the French text is what is shown
    if (!r) { engineFailed += 1; targets.push(u); if (back) backs.push(u); continue; }
    for (const x of r.glossed) glossed.add(x);
    missing.push(...r.missing);
    targets.push(r.text);
    if (back) backs.push(await back.translate(lang, 'fr', r.text));
  }
  const text = rebuild(targets);
  const checks = { ...checkField({ lang, risk, source: units.join('\n'), target: targets.join('\n'), back: back ? backs.join('\n') : null, missing }), units: units.length };
  if (engineFailed) checks.critical = [...checks.critical, 'engine_failed'];
  const reviewed = Boolean(previous?.review && previous?.text !== undefined && JSON.stringify(previous.text) === JSON.stringify(text));
  return { text, status: fieldStatus(checks, risk, reviewed), checks, ...(reviewed ? { review: previous.review } : {}) };
}

async function translateRecord({ engine, back, langs, kind, record, base }) {
  const hash = sourceHash(kind, record);
  const f = fileOf(kind, record.slug);
  const prev = readFile(f);
  // R11-E2 (OPP-11 / O020): each language keeps the French version it was made from (« version FR de référence »: sourceHash + sourceVerifiedAt). A French
  // change no longer wipes the other languages: they stay in the file as STALE (never shown — publicView compares each language's own reference) until redone
  const file = prev ? { ...prev, translations: { ...(prev.translations || {}) } } : { schema: SCHEMA, kind, slug: record.slug, recordId: record.id || null, translations: {} };
  for (const e of Object.values(file.translations)) if (e && !e.sourceHash && prev?.source?.hash) { e.sourceHash = prev.source.hash; e.sourceVerifiedAt = prev.source.verifiedAt || null; }
  file.schema = SCHEMA; file.kind = kind; file.slug = record.slug; file.recordId = record.id || null;
  // the French text that was translated is kept beside its translations: reviewers compare side by side, and the unit gate re-checks every shown field
  file.source = { lang: 'fr', hash, fields: Object.keys(FIELDS[kind]), values: sourceFields(kind, record), verifiedAt: record.date_verification || record.provenance?.verifiedAt || null,
    sourceUrl: record.source_url_exact || record.source_url || record.provenance?.sourceUrl || null, licence: record.contenu_json?.provenance?.licence || record.licence || null, readFrom: base };
  const done = [];
  for (const lang of langs) {
    const old = file.translations[lang];
    if (old && old.sourceHash === hash && old.engine === engine.id && old.backEngine === (back?.id || null) && old.checksVersion === CHECKS_VERSION) { done.push({ lang, skipped: true, status: recordStatus(old) }); continue; }
    const fields = {};
    for (const field of Object.keys(FIELDS[kind])) {
      const v = record[field];
      if (v === null || v === undefined || (typeof v === 'string' && !v.trim()) || (Array.isArray(v) && !v.length)) continue;
      fields[field] = await translateField(engine, back, lang, kind, field, v, old?.sourceHash === hash ? old?.fields?.[field] : undefined);
    }
    // machine output is a DRAFT for people (status auto_checked at best): only a recorded human review (review.by / review.at) makes it « human_reviewed »
    file.translations[lang] = { engine: engine.id, engineDigest: engine.digest, backEngine: back?.id || null, checksVersion: CHECKS_VERSION, translatedAt: new Date().toISOString(), review: null, fields,
      sourceHash: hash, sourceVerifiedAt: file.source.verifiedAt || null, machine: true };
    done.push({ lang, status: recordStatus(file.translations[lang]), withheld: Object.entries(fields).filter(([, x]) => x.status === 'withheld').map(([k, x]) => `${k}:${[...x.checks.critical, ...x.checks.warnings].join('+')}`) });
  }
  fs.mkdirSync(path.dirname(f), { recursive: true });
  fs.writeFileSync(f, `${JSON.stringify(file, null, 1)}\n`);
  return done;
}

/** the translation queue: what is missing, outdated (French changed) or orphaned (record withdrawn) */
export function queueOf(kind, records, langs) {
  const dir = path.join(OUT, kind);
  const present = fs.existsSync(dir) ? fs.readdirSync(dir).filter((x) => x.endsWith('.json')).map((x) => x.replace(/\.json$/, '')) : [];
  const slugs = new Set(records.map((r) => r.slug));
  const out = { missing: [], outdated: [], withdrawn: present.filter((s) => !slugs.has(s)) };
  for (const r of records) {
    const file = readFile(fileOf(kind, r.slug));
    for (const lang of langs) {
      if (!file?.translations?.[lang]) out.missing.push(`${r.slug}:${lang}`);
      else if ((file.translations[lang].sourceHash || file.source?.hash) !== sourceHash(kind, r)) out.outdated.push(`${r.slug}:${lang}`);
    }
  }
  return out;
}

async function main() {
  const base = (arg('base', 'https://www.accesdirectaide.fr')).replace(/\/$/, '');
  const langs = (arg('langs', 'en,tr,ar,de,uk')).split(',');
  const kinds = (arg('kinds', KINDS.join(','))).split(',').filter((k) => KINDS.includes(k));
  const only = arg('slug');
  const report = { base, startedAt: new Date().toISOString(), kinds: {}, engine: null };
  if (process.argv.includes('--status')) {
    for (const kind of kinds) report.kinds[kind] = queueOf(kind, await publishedRecords(base, kind), langs);
    console.log(JSON.stringify(report, null, 1));
    return;
  }
  const engine = new Engine(arg('engine', 'translategemma:4b'));
  const backModel = arg('back', arg('engine', 'translategemma:4b'));
  const back = backModel === 'none' ? null : backModel === engine.model ? engine : new Engine(backModel);
  report.engine = await engine.describe();
  for (const kind of kinds) {
    const records = (await publishedRecords(base, kind)).filter((r) => !only || r.slug === only);
    report.kinds[kind] = { records: records.length, results: [] };
    for (const record of records) {
      const done = await translateRecord({ engine, back, langs, kind, record, base });
      report.kinds[kind].results.push({ slug: record.slug, done });
      console.log(`${kind} ${record.slug} ${done.map((d) => `${d.lang}:${d.skipped ? 'kept' : d.status}${d.withheld?.length ? `(${d.withheld.join(' ')})` : ''}`).join(' ')}`);
    }
    if (!only) for (const slug of queueOf(kind, records, langs).withdrawn) { fs.rmSync(fileOf(kind, slug)); console.log(`${kind} ${slug} removed (no longer published)`); }
  }
  report.finishedAt = new Date().toISOString();
  report.engineStats = { forward: engine.stats, back: back && back !== engine ? back.stats : null };
  if (arg('report')) fs.writeFileSync(arg('report'), `${JSON.stringify(report, null, 1)}\n`);
  console.log(`TRANSLATE_DONE ${JSON.stringify({ engine: engine.id, stats: engine.stats, repairedSentences: repaired.count })}`);
}

if (isMainModule(import.meta.url)) main().catch((e) => { console.error(e?.stack || e); process.exitCode = 1; });

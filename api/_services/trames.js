// @ts-nocheck
/**
 * R11 phase C — the registry of the casework TRAMES (directive 01 §5, PRO-03; register D1-§5-*): code-versioned, declarative JSON in
 * data/reference/trames/ (one file per trame + the shared field library fields.v1.json + index.v1.json). Nothing here is a table: the database keeps
 * only the per-structure choices (Structure.settings_json.caseTrames) and, per document version, the exact templateKey / templateVersion.
 *
 *   - validateTrame(t, lib)        the schema rules: known keys and field types only, no HTML / script in any wording, every field classified
 *                                  (purpose, storage class, sensitivity, retention reference, analytics eligibility), i18n in the six languages,
 *                                  conditionals pointing at an earlier field, deterministic computations (sum / subtract) only;
 *   - validateAnswers(trame, ans)  sanitises and checks the answers of a document draft: per-field state VALUE | NOT_APPLICABLE | UNKNOWN | NOT_COLLECTED,
 *                                  required fields, conditionals (a hidden field's answer is dropped), types, lengths; never stores markup as markup
 *                                  (the renderer escapes everything; control characters are removed here);
 *   - computeTrame(trame, ans)     the budget arithmetic in integer cents (no entitlement, no inference; a missing amount is reported, not guessed);
 *   - structure activation          approved trames only (a DRAFT_AWAITING_EXPERT trame is never activatable); variants = duplicates of a NON-SENSITIVE,
 *                                  duplicable approved trame (label, hidden optional fields, extra required fields) with their own version; a
 *                                  sensitive trame cannot be duplicated (escalation: TEMPLATE_NEEDS_REVIEW).
 * A document snapshots the resolved schema it was written with, so a later template change never alters an earlier document.
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { sql } from 'drizzle-orm';
import { db as defaultDb } from '../../src/db/index.js';

export const LANGS = Object.freeze(['fr', 'en', 'de', 'tr', 'uk', 'ar']);
export const FIELD_TYPES = Object.freeze(['text', 'longtext', 'date', 'number', 'money', 'select', 'multiselect', 'domains', 'checklist', 'boolean', 'deadline_list', 'statement', 'prefill']);
export const ANSWER_STATES = Object.freeze(['VALUE', 'NOT_APPLICABLE', 'UNKNOWN', 'NOT_COLLECTED']);
export const ORIGINS = Object.freeze(['MANUAL', 'PREFILL', 'OVERRIDE', 'AI_REVIEWED']);
export const REVIEW_STATES = Object.freeze(['APPROVED', 'DRAFT_AWAITING_EXPERT']);
export const AUDIENCES = Object.freeze(['INTERNAL', 'CITIZEN', 'PARTNER']);
export const STORAGE_CLASSES = Object.freeze(['STRUCTURED_CODES', 'CASE_NARRATIVE']);
export const SENSITIVITIES = Object.freeze(['PERSONAL', 'SENSITIVE_CONTEXT', 'PROFESSIONAL_OPINION', 'FINANCIAL_SELF_DECLARED']);
/** a trame holding one of these cannot be duplicated by a structure without review */
export const SENSITIVE_FOR_DUPLICATION = Object.freeze(['PROFESSIONAL_OPINION', 'FINANCIAL_SELF_DECLARED']);
/** the prefill sources the server knows how to fill (api/_services/case-documents.js prefillOf) */
export const PREFILL_SOURCES = Object.freeze(['structure.name', 'person.display', 'episode.period', 'counts.appointments', 'counts.contacts', 'plan.goals', 'tasks.summary',
  'demarches.list', 'referrals.list', 'contacts.citizen', 'contacts.internal']);
/** domains with purpose-specific controls (directive 01 §5): never offered by the generic « domaines » field */
export const PROTECTED_DOMAINS = Object.freeze(['protection-enfance', 'violences', 'sante-mentale', 'protection-majeurs']);
export const DEADLINE_KINDS = Object.freeze(['DEADLINE', 'RENEWAL', 'APPEAL']);
const KEY_RE = /^[a-z][a-z0-9_]{1,47}$/;
const TEMPLATE_KEY_RE = /^[a-z][a-z0-9_.-]{1,63}$/;
const VERSION_RE = /^[A-Za-z0-9_.-]{1,32}$/;
const CODE_RE = /^[A-Z][A-Z0-9_]{1,63}$/;
const MARKUP = /[<>]|javascript:|\{\{|\$\{/i;
const MAX_MONEY_CENTS = 1e9;   // 10 000 000,00 €

const DIR = () => path.join(process.cwd(), 'data/reference/trames');
const readJson = (f) => JSON.parse(fs.readFileSync(path.join(DIR(), f), 'utf8'));

// ───────────── schema validation (run at load and by the unit gate)
function checkI18n(v, where, errors, { required = true, max = 400 } = {}) {
  if (v === undefined || v === null) { if (required) errors.push(`${where}: missing wording`); return; }
  if (typeof v !== 'object') { errors.push(`${where}: wording must be an object of languages`); return; }
  for (const l of LANGS) {
    const s = v[l];
    if (typeof s !== 'string' || !s.trim()) errors.push(`${where}: missing ${l}`);
    else if (s.length > max) errors.push(`${where}: ${l} too long`);
    else if (MARKUP.test(s)) errors.push(`${where}: ${l} contains markup or a template expression`);
  }
  for (const k of Object.keys(v)) if (!LANGS.includes(k)) errors.push(`${where}: unknown language ${k}`);
}

/** @returns {string[]} the problems of one library field */
export function validateField(key, fd, where = `field ${key}`) {
  const e = [];
  // nosemgrep: regex_dos -- constant linear-time regex (no nested unbounded quantifier) on bounded or trusted input
  if (!KEY_RE.test(key)) e.push(`${where}: invalid key`);
  if (!FIELD_TYPES.includes(fd?.type)) return [...e, `${where}: unknown type ${fd?.type}`];
  const allowed = ['type', 'label', 'help', 'classification', 'purpose', 'maxLength', 'options', 'states', 'source', 'internalOnly', 'group', 'text'];
  for (const k of Object.keys(fd)) if (!allowed.includes(k)) e.push(`${where}: unknown property ${k}`);
  checkI18n(fd.label, `${where}.label`, e, { max: 160 });
  if (fd.help !== undefined) checkI18n(fd.help, `${where}.help`, e, { max: 400 });
  if (fd.type === 'statement') checkI18n(fd.text, `${where}.text`, e, { max: 800 });
  const c = fd.classification || {};
  if (!STORAGE_CLASSES.includes(c.storageClass)) e.push(`${where}: storage class missing`);
  if (!SENSITIVITIES.includes(c.sensitivity)) e.push(`${where}: sensitivity missing`);
  if (!/^[A-Z][A-Z0-9_]{2,63}$/.test(String(c.retentionRef || ''))) e.push(`${where}: retention reference missing`);
  if (typeof c.analyticsEligible !== 'boolean') e.push(`${where}: analytics eligibility missing`);
  if (c.analyticsEligible === true) e.push(`${where}: no trame field is analytics-eligible in this version`);
  if (!CODE_RE.test(String(fd.purpose || ''))) e.push(`${where}: purpose missing`);
  if (['text', 'longtext'].includes(fd.type) && !(Number.isInteger(fd.maxLength) && fd.maxLength > 0 && fd.maxLength <= 4000)) e.push(`${where}: maxLength 1..4000 required`);
  if (['select', 'multiselect', 'checklist'].includes(fd.type)) {
    if (!Array.isArray(fd.options) || !fd.options.length || fd.options.length > 40) e.push(`${where}: 1..40 options required`);
    else {
      const seen = new Set();
      for (const o of fd.options) {
        if (!CODE_RE.test(String(o?.code || '')) || seen.has(o.code)) e.push(`${where}: option code invalid or repeated`);
        seen.add(o?.code);
        checkI18n(o?.label, `${where}.option ${o?.code}`, e, { max: 160 });
      }
    }
  }
  if (fd.type === 'checklist' && !(Array.isArray(fd.states) && fd.states.every((s) => CODE_RE.test(s)))) e.push(`${where}: checklist states required`);
  if (fd.type === 'prefill' && !PREFILL_SOURCES.includes(fd.source)) e.push(`${where}: unknown prefill source`);
  if (fd.type === 'money' && !['income', 'expense'].includes(fd.group)) e.push(`${where}: money group must be income or expense`);
  return e;
}

/** @returns {string[]} the problems of one trame against the library */
export function validateTrame(t, lib) {
  const e = [];
  const where = `trame ${t?.key}`;
  if (t?.schema !== 'ada.trame/1') e.push(`${where}: schema`);
  // nosemgrep: regex_dos -- constant linear-time regex (no nested unbounded quantifier) on bounded or trusted input
  if (!TEMPLATE_KEY_RE.test(String(t?.key || ''))) e.push(`${where}: invalid key`);
  // nosemgrep: regex_dos -- constant linear-time regex (no nested unbounded quantifier) on bounded or trusted input
  if (!VERSION_RE.test(String(t?.version || ''))) e.push(`${where}: invalid version`);
  if (!REVIEW_STATES.includes(t?.reviewState)) e.push(`${where}: review state`);
  // nosemgrep: regex_dos -- constant linear-time regex (no nested unbounded quantifier) on bounded or trusted input
  if (t?.reviewState === 'APPROVED' && !(t.reviewedBy && /^\d{4}-\d{2}-\d{2}$/.test(String(t.reviewedAt || '')))) e.push(`${where}: an approved trame names its review`);
  // nosemgrep: regex_dos -- constant linear-time regex (no nested unbounded quantifier) on bounded or trusted input
  if (!t?.source?.kind || MARKUP.test(String(t?.source?.note || ''))) e.push(`${where}: source`);
  // nosemgrep: regex_dos -- constant linear-time regex (no nested unbounded quantifier) on bounded or trusted input
  if (!CODE_RE.test(String(t?.documentType || ''))) e.push(`${where}: document type`);
  if (!['SHORT', 'EXPANDED'].includes(t?.form)) e.push(`${where}: form`);
  if (!Array.isArray(t?.audiences) || !t.audiences.length || t.audiences.some((a) => !AUDIENCES.includes(a))) e.push(`${where}: audiences`);
  checkI18n(t?.label, `${where}.label`, e, { max: 160 });
  if (t?.description !== undefined) checkI18n(t.description, `${where}.description`, e, { max: 600 });
  const allowedTop = ['schema', 'key', 'version', 'reviewState', 'reviewedBy', 'reviewedAt', 'source', 'owner', 'duplicable', 'documentType', 'form', 'audiences', 'label', 'description', 'sections', 'computed'];
  for (const k of Object.keys(t || {})) if (!allowedTop.includes(k)) e.push(`${where}: unknown property ${k}`);
  const seen = [];
  if (!Array.isArray(t?.sections) || !t.sections.length) e.push(`${where}: sections`);
  for (const s of t?.sections || []) {
    if (!KEY_RE.test(String(s?.key || ''))) e.push(`${where}: section key`);
    checkI18n(s?.label, `${where}.section ${s?.key}`, e, { max: 160 });
    for (const f of s?.fields || []) {
      const fd = lib[f?.ref];
      if (!fd) { e.push(`${where}: unknown field ${f?.ref}`); continue; }
      if (seen.includes(f.ref)) e.push(`${where}: field ${f.ref} repeated`);
      if (!['required', 'optional'].includes(f.requirement)) e.push(`${where}: field ${f.ref} requirement`);
      if (fd.internalOnly && t.audiences.some((a) => a !== 'INTERNAL')) e.push(`${where}: internal-only field ${f.ref} in a shareable trame`);
      if (f.showIf) {
        if (!seen.includes(f.showIf.field)) e.push(`${where}: field ${f.ref} condition must point at an earlier field`);
        if (!['string', 'boolean'].includes(typeof f.showIf.equals)) e.push(`${where}: field ${f.ref} condition value`);
      }
      for (const k of Object.keys(f)) if (!['ref', 'requirement', 'showIf'].includes(k)) e.push(`${where}: field ${f.ref} unknown property ${k}`);
      seen.push(f.ref);
    }
  }
  for (const c of t?.computed || []) {
    if (!KEY_RE.test(String(c?.key || ''))) e.push(`${where}: computed key`);
    checkI18n(c?.label, `${where}.computed ${c?.key}`, e, { max: 160 });
    if (c.op === 'sum') { if (!['income', 'expense'].includes(c.group)) e.push(`${where}: computed sum group`); }
    else if (c.op === 'subtract') { if (!(Array.isArray(c.args) && c.args.length === 2)) e.push(`${where}: computed subtract args`); }
    else e.push(`${where}: computed op ${c.op} not allowed`);
  }
  return e;
}

// ───────────── the registry (loaded once, validated; a broken file throws at load — the unit gate loads it)
let cache = null;
export function registry() {
  if (cache) return cache;
  const index = readJson('index.v1.json');
  const lib = readJson(index.library).fields;
  const errors = [];
  for (const [k, fd] of Object.entries(lib)) errors.push(...validateField(k, fd));
  const trames = new Map();
  for (const it of index.trames) {
    const t = readJson(it.file);
    if (t.key !== it.key || t.version !== it.version || t.reviewState !== it.reviewState) errors.push(`index entry ${it.key}: does not match its file`);
    errors.push(...validateTrame(t, lib));
    trames.set(`${t.key}@${t.version}`, t);
  }
  if (errors.length) throw new Error(`Invalid trames registry: ${errors.slice(0, 10).join('; ')}`);
  let domains = [];
  try { domains = JSON.parse(fs.readFileSync(path.join(process.cwd(), 'data/reference/social-domains.v1.json'), 'utf8')).domains.map((d) => ({ id: d.id, fr: d.fr })).filter((d) => !PROTECTED_DOMAINS.includes(d.id)); } catch { domains = []; }
  cache = { index, lib, trames, domains };
  return cache;
}
/** tests only */
export const _resetRegistry = () => { cache = null; };

/** a trame of the library, by key and version (latest approved when no version) */
export function libraryTrame(key, version = null) {
  const r = registry();
  if (version) return r.trames.get(`${key}@${version}`) || null;
  const all = [...r.trames.values()].filter((t) => t.key === key);
  return all.sort((a, b) => String(b.version).localeCompare(String(a.version), 'en', { numeric: true }))[0] || null;
}

/** the trame resolved for a document: library fields expanded, variant applied; this whole object is snapshot into the document body */
export function resolveTrame(t, variant = null) {
  const { lib } = registry();
  const hidden = new Set(variant?.hidden || []); const extraRequired = new Set(variant?.required || []);
  return {
    key: variant ? variant.key : t.key, version: variant ? variant.version : t.version, baseKey: t.key, baseVersion: t.version, reviewState: t.reviewState,
    documentType: t.documentType, form: t.form, audiences: t.audiences, source: t.source,
    label: variant?.label ? { ...t.label, fr: variant.label } : t.label, description: t.description || null,
    sections: t.sections.map((s) => ({ key: s.key, label: s.label, fields: s.fields.filter((f) => !(hidden.has(f.ref) && f.requirement === 'optional')).map((f) => {
      const fd = lib[f.ref];
      return { key: f.ref, type: fd.type, label: fd.label, help: fd.help || null, text: fd.text || null, requirement: extraRequired.has(f.ref) ? 'required' : f.requirement, showIf: f.showIf || null,
        maxLength: fd.maxLength || null, options: fd.options || null, states: fd.states || null, source: fd.source || null, group: fd.group || null, internalOnly: fd.internalOnly === true,
        classification: fd.classification, purpose: fd.purpose };
    }) })).filter((s) => s.fields.length),
    computed: t.computed || [],
  };
}

/** a trame is sensitive for duplication when one of its fields is a professional opinion, a self-declared financial amount or internal-only */
export function trameSensitive(t) {
  const { lib } = registry();
  return t.sections.some((s) => s.fields.some((f) => SENSITIVE_FOR_DUPLICATION.includes(lib[f.ref]?.classification?.sensitivity) || lib[f.ref]?.internalOnly));
}

// ───────────── answers
/** drops control characters (keeps tab and line breaks) and the bidirectional overrides / isolates (a reversed text could disguise what is shown) */
const UNSAFE_CHAR = (c) => (c < 32 && c !== 9 && c !== 10 && c !== 13) || c === 127 || (c >= 0x202a && c <= 0x202e) || (c >= 0x2066 && c <= 0x2069);
const clean = (v) => [...String(v ?? '').normalize('NFC')].filter((ch) => !UNSAFE_CHAR(ch.charCodeAt(0))).join('').trim();
const isDate = (s) => /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(new Date(`${s}T00:00:00Z`).getTime()) && new Date(`${s}T00:00:00Z`).toISOString().slice(0, 10) === s;
/** a money amount as integer cents (« 1 234,50 », « 1234.5 » …); null when invalid */
export function centsOf(v) {
  const s = clean(v).replace(/[\s\u00A0\u202F€]/g, '').replace(',', '.');
  if (!/^\d{1,8}(\.\d{1,2})?$/.test(s)) return null;
  const [i, d = ''] = s.split('.');
  const c = Number(i) * 100 + Number((d + '00').slice(0, 2));
  return c <= MAX_MONEY_CENTS ? c : null;
}
export const formatCents = (c) => `${Math.trunc(c / 100)}.${String(Math.abs(c % 100)).padStart(2, '0')}`;

function visible(field, answers) {
  if (!field.showIf) return true;
  const a = answers[field.showIf.field];
  return a?.state === 'VALUE' && a.value === field.showIf.equals;
}

/**
 * Sanitise and check the answers of a resolved trame.
 * @param {any} trame resolved (resolveTrame) @param {Record<string, any>} input field → { state, value, origin, overrideReason }
 * @param {{ final?: boolean, audience?: string }} [o] final: required fields must be answered (VALUE, NOT_APPLICABLE or UNKNOWN chosen explicitly)
 * @returns {{ ok: boolean, answers: Record<string, any>, errors: { field: string, code: string }[] }}
 */
export function validateAnswers(trame, input, o = {}) {
  const answers = {}; const errors = [];
  const src = input && typeof input === 'object' ? input : {};
  const domainIds = new Set(registry().domains.map((d) => d.id));
  for (const k of Object.keys(src)) if (!trame.sections.some((s) => s.fields.some((f) => f.key === k))) errors.push({ field: k, code: 'UNKNOWN_FIELD' });
  for (const s of trame.sections) for (const f of s.fields) {
    if (f.type === 'statement') continue;
    const raw = src[f.key];
    if (!visible(f, answers)) continue;   // a hidden field's answer is dropped
    if (raw === undefined || raw === null) { if (o.final && f.requirement === 'required') errors.push({ field: f.key, code: 'REQUIRED' }); continue; }
    const state = ANSWER_STATES.includes(raw.state) ? raw.state : 'VALUE';
    const origin = ORIGINS.includes(raw.origin) ? raw.origin : 'MANUAL';
    if (f.internalOnly && o.audience && o.audience !== 'INTERNAL') { errors.push({ field: f.key, code: 'INTERNAL_NOT_SHAREABLE' }); continue; }
    if (state !== 'VALUE') {
      if (o.final && f.requirement === 'required' && state === 'NOT_COLLECTED') errors.push({ field: f.key, code: 'REQUIRED' });
      answers[f.key] = { state, origin: 'MANUAL' }; continue;
    }
    let value; let bad = null;
    switch (f.type) {
      case 'text': case 'longtext': {
        value = clean(raw.value); if (f.type === 'text') value = value.replace(/\s*\n\s*/g, ' ');
        if (!value) bad = 'EMPTY'; else if (value.length > (f.maxLength || 4000)) bad = 'TOO_LONG';
        break;
      }
      case 'date': value = clean(raw.value); if (!isDate(value)) bad = 'INVALID_DATE'; break;
      case 'number': { const n = Number(clean(raw.value)); if (!Number.isFinite(n) || n < 0 || n > 1e7) bad = 'INVALID_NUMBER'; else value = n; break; }
      case 'money': { const c = centsOf(raw.value); if (c === null) bad = 'INVALID_AMOUNT'; else value = formatCents(c); break; }
      case 'select': value = clean(raw.value); if (!f.options.some((x) => x.code === value)) bad = 'INVALID_OPTION'; break;
      case 'multiselect': value = Array.isArray(raw.value) ? [...new Set(raw.value.map(clean))] : null; if (!value || !value.length || value.some((v) => !f.options.some((x) => x.code === v))) bad = 'INVALID_OPTION'; break;
      case 'domains': value = Array.isArray(raw.value) ? [...new Set(raw.value.map(clean))] : null; if (!value || !value.length || value.length > 20 || value.some((v) => !domainIds.has(v))) bad = 'INVALID_DOMAIN'; break;
      case 'checklist': {
        value = {};
        for (const [k, v] of Object.entries(raw.value && typeof raw.value === 'object' ? raw.value : {})) {
          if (!f.options.some((x) => x.code === k) || !f.states.includes(v)) { bad = 'INVALID_OPTION'; break; }
          value[k] = v;
        }
        if (!bad && !Object.keys(value).length) bad = 'EMPTY';
        break;
      }
      case 'boolean': if (typeof raw.value !== 'boolean') bad = 'INVALID_BOOLEAN'; else value = raw.value; break;
      case 'deadline_list': {
        const list = Array.isArray(raw.value) ? raw.value : null;
        if (!list || !list.length || list.length > 30) { bad = 'INVALID_LIST'; break; }
        value = [];
        for (const it of list) {
          const label = clean(it?.label).replace(/\s*\n\s*/g, ' '); const date = clean(it?.date); const kind = DEADLINE_KINDS.includes(it?.kind) ? it.kind : 'DEADLINE';
          const sourceRef = it?.sourceRef ? clean(it.sourceRef) : null;
          if (!label || label.length > 200 || !isDate(date) || (sourceRef && !/^(aide|demarche):[A-Za-z0-9-]{1,64}$/.test(sourceRef))) { bad = 'INVALID_ITEM'; break; }
          value.push({ label, date, kind, sourceRef });
        }
        break;
      }
      case 'prefill': {
        // the server's snapshot lines (case-documents.js); a professional may exclude them or override them with a labelled manual text
        if (origin === 'OVERRIDE') {
          value = clean(raw.value); const reason = clean(raw.overrideReason);
          if (!value || value.length > 2000) bad = 'INVALID_OVERRIDE'; else if (!reason || reason.length > 200) bad = 'OVERRIDE_REASON_REQUIRED';
          else { answers[f.key] = { state, origin, value, overrideReason: reason }; continue; }
        } else {
          value = Array.isArray(raw.value) ? raw.value.map((x) => clean(x).replace(/\s*\n\s*/g, ' ')).filter(Boolean).slice(0, 60) : null;
          if (!value || value.some((x) => x.length > 600)) bad = 'INVALID_PREFILL';
        }
        break;
      }
      default: bad = 'UNKNOWN_TYPE';
    }
    if (bad) { errors.push({ field: f.key, code: bad }); continue; }
    answers[f.key] = { state, origin: f.type === 'prefill' ? (origin === 'OVERRIDE' ? 'OVERRIDE' : 'PREFILL') : origin === 'AI_REVIEWED' ? 'AI_REVIEWED' : 'MANUAL', value };
  }
  return { ok: errors.length === 0, answers, errors };
}

/** deterministic arithmetic of the budget trame, in integer cents; amounts not given are listed, never guessed */
export function computeTrame(trame, answers) {
  const out = {};
  const moneyFields = trame.sections.flatMap((s) => s.fields).filter((f) => f.type === 'money');
  for (const c of trame.computed || []) {
    if (c.op === 'sum') {
      const fs2 = moneyFields.filter((f) => f.group === c.group);
      const given = fs2.filter((f) => answers[f.key]?.state === 'VALUE');
      const total = given.reduce((a, f) => a + centsOf(answers[f.key].value), 0);
      out[c.key] = { cents: total, value: formatCents(total), missing: fs2.filter((f) => answers[f.key]?.state !== 'VALUE' && answers[f.key]?.state !== 'NOT_APPLICABLE').map((f) => f.key), label: c.label };
    } else if (c.op === 'subtract') {
      const [a, b] = c.args.map((k) => out[k]);
      if (!a || !b) continue;
      const cents = a.cents - b.cents;
      out[c.key] = { cents, value: `${cents < 0 ? '-' : ''}${formatCents(Math.abs(cents))}`, missing: [...a.missing, ...b.missing], label: c.label };
    }
  }
  return out;
}

// ───────────── per-structure choices (Structure.settings_json.caseTrames)
const EMPTY = () => ({ active: null, variants: [], reviewRequired: {} });
export async function structureTrameSettings(structureId, db = defaultDb) {
  const r = (await db.execute(sql`SELECT settings_json -> 'caseTrames' AS v FROM "Structure" WHERE id = ${structureId}`)).rows[0];
  const v = r?.v && typeof r.v === 'object' ? r.v : {};
  return { ...EMPTY(), ...v, variants: Array.isArray(v.variants) ? v.variants : [], reviewRequired: v.reviewRequired && typeof v.reviewRequired === 'object' ? v.reviewRequired : {} };
}
async function saveSettings(structureId, s, db) {
  const clean2 = { active: s.active, variants: s.variants.slice(0, 50), reviewRequired: s.reviewRequired };
  if (JSON.stringify(clean2).length > 60000) throw new Error('caseTrames too large');
  await db.execute(sql`UPDATE "Structure" SET settings_json = jsonb_set(coalesce(settings_json, '{}'::jsonb), '{caseTrames}', ${JSON.stringify(clean2)}::jsonb, true) WHERE id = ${structureId}`);
}

/** the trames a member of this structure may use now: active approved library trames + active variants (default: every approved library trame) */
export async function availableTrames(structureId, db = defaultDb) {
  const r = registry(); const s = await structureTrameSettings(structureId, db);
  const latest = new Map();
  for (const t of r.trames.values()) if (!latest.has(t.key) || String(t.version).localeCompare(latest.get(t.key).version, 'en', { numeric: true }) > 0) latest.set(t.key, t);
  const library = [...latest.values()];
  const isActive = (k) => (s.active ? s.active.includes(k) : true);
  const out = [];
  for (const t of library) {
    const resolved = resolveTrame(t);
    out.push({ ...resolved, kind: 'LIBRARY', active: t.reviewState === 'APPROVED' && isActive(t.key), activatable: t.reviewState === 'APPROVED', duplicable: t.duplicable !== false && t.reviewState === 'APPROVED' && !trameSensitive(t),
      sensitive: trameSensitive(t), reviewRequired: s.reviewRequired[t.key] === true });
  }
  for (const v of s.variants.filter((x) => !x.retiredAt)) {
    const base = libraryTrame(v.baseKey, v.baseVersion);
    if (!base || base.reviewState !== 'APPROVED') continue;
    out.push({ ...resolveTrame(base, v), kind: 'VARIANT', active: isActive(v.key), activatable: true, duplicable: false, sensitive: false, reviewRequired: s.reviewRequired[v.key] === true });
  }
  return { trames: out, domains: r.domains, settings: { customised: Boolean(s.active) } };
}

/** the resolved trame a NEW document may use (active, approved) — or null */
export async function trameForUse(structureId, key, db = defaultDb) {
  const { trames } = await availableTrames(structureId, db);
  return trames.find((t) => t.key === String(key || '') && t.active) || null;
}

const bad = (code, message, status = 400) => ({ ok: false, status, code, message });
const isAdmin = (ctx) => ['structure_admin', 'STRUCTURE_ADMIN'].includes(String(ctx?.role || ''));

/**
 * Structure administration of the trames: activate / deactivate, require an internal review before finalisation, duplicate a non-sensitive trame into a
 * variant (label, hidden optional fields, extra required fields), update a variant (new version; documents keep the old one), retire a variant.
 */
export async function adminTrames(ctx, input, db = defaultDb) {
  if (!isAdmin(ctx)) return bad('forbidden', 'Réservé aux responsables de la structure.', 403);
  const s = await structureTrameSettings(ctx.structureId, db);
  const { trames } = await availableTrames(ctx.structureId, db);
  const action = String(input?.op || '');
  const key = String(input?.key || '');
  const target = trames.find((t) => t.key === key);
  if (['activate', 'deactivate', 'review_required'].includes(action) && !target) return bad('not_found', 'Trame inconnue.', 404);
  if (action === 'activate' || action === 'deactivate') {
    if (action === 'activate' && !target.activatable) return bad('TEMPLATE_NOT_APPROVED', 'Cette trame est un projet en attente de validation par un expert : elle ne peut pas être activée.', 409);
    const active = new Set(s.active || trames.filter((t) => t.active).map((t) => t.key));
    if (action === 'activate') active.add(key); else active.delete(key);
    s.active = [...active].sort();
  } else if (action === 'review_required') {
    s.reviewRequired = { ...s.reviewRequired, [key]: input?.value === true };
  } else if (action === 'duplicate') {
    const base = libraryTrame(key);
    if (!base) return bad('not_found', 'Trame inconnue.', 404);
    if (base.reviewState !== 'APPROVED' || base.duplicable === false) return bad('TEMPLATE_NOT_DUPLICABLE', 'Cette trame ne peut pas être dupliquée.', 409);
    if (trameSensitive(base)) return bad('TEMPLATE_NEEDS_REVIEW', 'Cette trame contient des champs sensibles (analyse professionnelle, montants, notes internes) : une variante demande une revue par l’équipe éditoriale d’ADA.', 409);
    const v = variantOf(base, input, null);
    if (!v.ok) return v;
    s.variants.push(v.variant);
    s.active = [...new Set([...(s.active || trames.filter((t) => t.active).map((t) => t.key)), v.variant.key])].sort();
  } else if (action === 'update_variant' || action === 'retire_variant') {
    const i = s.variants.findIndex((x) => x.key === key && !x.retiredAt);
    if (i < 0) return bad('not_found', 'Variante inconnue.', 404);
    if (action === 'retire_variant') { s.variants[i] = { ...s.variants[i], retiredAt: new Date().toISOString() }; s.active = (s.active || []).filter((k) => k !== key); }
    else {
      const base = libraryTrame(s.variants[i].baseKey, s.variants[i].baseVersion);
      const v = variantOf(base, input, s.variants[i]);
      if (!v.ok) return v;
      s.variants[i] = { ...s.variants[i], retiredAt: new Date().toISOString(), supersededBy: v.variant.version };
      s.variants.push(v.variant);
    }
  } else return bad('INVALID_ACTION', 'Action inconnue.');
  await saveSettings(ctx.structureId, s, db);
  return { ok: true, status: 200, ...(await availableTrames(ctx.structureId, db)) };
}

function variantOf(base, input, prev) {
  const label = clean(input?.label);
  if (!label || label.length > 120 || MARKUP.test(label)) return bad('INVALID_LABEL', 'Nom de la variante : 1 à 120 caractères, sans balises.');
  const fieldsOf = base.sections.flatMap((s) => s.fields);
  const hidden = Array.isArray(input?.hidden) ? [...new Set(input.hidden.map(String))] : [];
  const required = Array.isArray(input?.required) ? [...new Set(input.required.map(String))] : [];
  if (hidden.some((k) => !fieldsOf.some((f) => f.ref === k && f.requirement === 'optional'))) return bad('INVALID_FIELDS', 'Seuls les champs facultatifs peuvent être masqués.');
  if (required.some((k) => !fieldsOf.some((f) => f.ref === k)) || required.some((k) => hidden.includes(k))) return bad('INVALID_FIELDS', 'Champ obligatoire inconnu ou masqué.');
  const n = prev ? Number(String(prev.version).split('-s')[1] || 1) + 1 : 1;
  const key = prev ? prev.key : `${base.key}.s${crypto.randomBytes(3).toString('hex')}`;
  return { ok: true, variant: { key, version: `${base.version}-s${n}`, baseKey: base.key, baseVersion: base.version, label, hidden, required, createdAt: new Date().toISOString() } };
}

/** the resolved trame of an existing document version (the exact key + version it was written with), or null */
export async function trameOfVersion(structureId, templateKey, templateVersion, db = defaultDb) {
  const lib = libraryTrame(templateKey, templateVersion);
  if (lib) return resolveTrame(lib);
  const s = await structureTrameSettings(structureId, db);
  const v = s.variants.find((x) => x.key === templateKey && x.version === templateVersion);
  if (!v) return null;
  const base = libraryTrame(v.baseKey, v.baseVersion);
  return base ? resolveTrame(base, v) : null;
}

// @ts-nocheck
/**
 * R11 phase E2 (owner programme 01/12/2026; D1 §11A CC:OPP-06 / OPP-24, GPT:O004; D3 §19 source and content governance) — source QUALITY on top of the
 * automatic verification chain (chain.js, sole writer content-verification.js). Nothing here publishes, withdraws or rewrites a record: it only RAISES
 * items for a person in the existing review queue (ReviewQueueItem) and, after a named administrator reviewed one, lets that person put a non-personal
 * summary in the public register of official-information contradictions. A machine guess is never published (fail closed).
 *
 *   1. successor sources: a source retired with a successor (SourceRegistryEntry.successorSourceId, set by the monthly visit) is followed to the active
 *      one; a chain that loops or ends on a retired source is raised (SOURCE_SUCCESSOR);
 *   2. per-publisher freshness SLA: each source's expected cadence (updateFrequency) gives a delay after which its last successful reading is STALE;
 *   3. conflicting sources: readings of the same fact by different official sources that disagree → SOURCE_CONFLICT (the rights register's conflicts[]
 *      are such readings, quoted by ADA engineering from the official texts);
 *   4. court / appeal decisions (Légifrance JURI / CETA / CONSTIT, Cour de cassation, Conseil d'État, cours et tribunaux): never an automatic authority —
 *      chain.authorityFor refuses them (requiresExpertReview), and a record citing one is raised for expert review (COURT_SOURCE_EXPERT_REVIEW);
 *   5. affected items: when the official fiche behind a rule changed after the rule's review date (Service-Public « dateDerniereModificationImportante »),
 *      the rule, the aides / démarches that cite the fiche and the NUMBER of Mon Parcours steps that hold those aides are listed in an explained change
 *      notice (RULE_SOURCE_CHANGED). People are never notified automatically: a reviewer decides.
 * The pass runs at the end of the nightly veille (audit stage, never failing the run) and on demand from /api/admin/source-quality.
 */
import crypto from 'node:crypto';
import { and, eq, sql } from 'drizzle-orm';
import { ReviewQueueItem, AuditLog } from '../../../src/db/schema.js';
import { containsIdentifiers } from '../../_utils/redact.js';

export const ORIGIN = 'source-quality';
export const REASONS = Object.freeze({
  SOURCE_STALE: 'SOURCE_STALE', SOURCE_SUCCESSOR: 'SOURCE_SUCCESSOR', SOURCE_CONFLICT: 'SOURCE_CONFLICT', COURT_SOURCE_EXPERT_REVIEW: 'COURT_SOURCE_EXPERT_REVIEW',
  RULE_SOURCE_CHANGED: 'RULE_SOURCE_CHANGED', CORRECTION_REQUEST: 'CORRECTION_REQUEST',
});
const DAY = 864e5;

// ───────────── 2. freshness SLA per publisher
/** days after which a source read at this cadence is late (its own cadence + a margin for a missed night / week) */
export const SLA_DAYS = Object.freeze({ quotidienne: 3, hebdomadaire: 14, mensuelle: 45, continue: 30 });
export const DEFAULT_SLA_DAYS = 30;
/** a verified record is expected to be re-read within its publisher's SLA plus this margin (the veille re-reads nightly; a gap means it could not) */
export const CONTENT_MARGIN_DAYS = 30;
export const slaDaysOf = (entry) => SLA_DAYS[String(entry?.updateFrequency || entry?.frequency || '').toLowerCase()] ?? DEFAULT_SLA_DAYS;

/** @returns {{ sourceId: string, slaDays: number, lastSuccessAt: string|null, ageDays: number|null, flag: 'FRESH'|'STALE'|'NEVER_READ'|'RETIRED'|'PAUSED' }} */
export function sourceFreshness(entry, now = new Date()) {
  const slaDays = slaDaysOf(entry);
  const base = { sourceId: entry.sourceId, publisher: entry.name || entry.sourceId, slaDays, lastSuccessAt: entry.lastSuccessAt ? new Date(entry.lastSuccessAt).toISOString() : null, ageDays: null };
  if (entry.status === 'DISABLED') return { ...base, flag: 'RETIRED' };
  if (entry.status === 'PAUSED') return { ...base, flag: 'PAUSED' };
  // the seed of « continue » sources (Légifrance, data.gouv.fr) is consulted on demand, never synced: no last success is not a failure there
  if (!entry.lastSuccessAt) return { ...base, flag: String(entry.updateFrequency || '').toLowerCase() === 'continue' ? 'FRESH' : 'NEVER_READ' };
  const ageDays = Math.floor((now.getTime() - new Date(entry.lastSuccessAt).getTime()) / DAY);
  return { ...base, ageDays, flag: ageDays > slaDays ? 'STALE' : 'FRESH' };
}

/** is a verified record past its publisher's SLA (+ margin)? @param {{ date_verification?: any }} row @param {object|null} entry */
export function contentFreshness(row, entry, now = new Date()) {
  const limit = slaDaysOf(entry) + CONTENT_MARGIN_DAYS;
  if (!row?.date_verification) return { flag: 'NEVER_VERIFIED', limitDays: limit, ageDays: null };
  const ageDays = Math.floor((now.getTime() - new Date(row.date_verification).getTime()) / DAY);
  return { flag: ageDays > limit ? 'STALE' : 'FRESH', limitDays: limit, ageDays };
}

// ───────────── 1. successor sources
/**
 * Follows successorSourceId from a source to the one that replaced it. @param {Array<{ sourceId: string, status: string, successorSourceId?: string|null }>} entries
 * @returns {{ chain: string[], active: string|null, problem: null|'CYCLE'|'ENDS_RETIRED'|'UNKNOWN_SUCCESSOR' }}
 */
export function successorChain(entries, sourceId) {
  const by = new Map(entries.map((e) => [e.sourceId, e]));
  const chain = [sourceId]; let cur = by.get(sourceId);
  while (cur && cur.successorSourceId) {
    if (chain.includes(cur.successorSourceId)) return { chain: [...chain, cur.successorSourceId], active: null, problem: 'CYCLE' };
    chain.push(cur.successorSourceId);
    const next = by.get(cur.successorSourceId);
    if (!next) return { chain, active: null, problem: 'UNKNOWN_SUCCESSOR' };
    cur = next;
  }
  if (!cur) return { chain, active: null, problem: 'UNKNOWN_SUCCESSOR' };
  if (cur.status === 'DISABLED' || cur.status === 'ERROR') return { chain, active: null, problem: chain.length > 1 ? 'ENDS_RETIRED' : null };
  return { chain, active: cur.sourceId, problem: null };
}

// ───────────── 4. court / appeal category
const COURT_HOSTS = ['courdecassation.fr', 'conseil-etat.fr', 'conseil-constitutionnel.fr', 'cours-appel.justice.fr', 'tribunal-administratif.fr', 'cour-administrative-appel.fr', 'cnda.fr', 'curia.europa.eu', 'hudoc.echr.coe.int'];
const LEGIFRANCE_COURT_PATH = /^\/(juri|ceta|constit|cnil|jufi)\b/i;   // Légifrance decision collections (judicial, administrative, constitutional, CNIL, financial)
/** @returns {'COURT_DECISION'|'LEGAL_TEXT'|'OFFICIAL_INFO'|'UNKNOWN'} */
export function sourceCategory(url) {
  let u;
  try { u = new URL(String(url)); } catch { return 'UNKNOWN'; }
  const host = u.hostname.toLowerCase().replace(/^www\./, '');
  if (COURT_HOSTS.some((d) => host === d || host.endsWith(`.${d}`))) return 'COURT_DECISION';
  if (host === 'legifrance.gouv.fr') return LEGIFRANCE_COURT_PATH.test(u.pathname) || /JURITEXT|CETATEXT|CONSTEXT/i.test(u.pathname) ? 'COURT_DECISION' : 'LEGAL_TEXT';
  if (/(^|\.)gouv\.fr$|(^|\.)service-public\.(gouv\.)?fr$/.test(host)) return 'OFFICIAL_INFO';
  return 'UNKNOWN';
}
/** a court or appeal decision is read by an expert, never applied by the machine (one decision is not the rule; its scope needs a lawyer) */
export const requiresExpertReview = (url) => sourceCategory(url) === 'COURT_DECISION';

// ───────────── 3. conflicting sources
const normValue = (v) => String(v ?? '').toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/[\u00a0\u202f\s]+/g, ' ').replace(/(\d)[ .](?=\d{3}\b)/g, '$1').replace(/,/g, '.').trim();
/**
 * Readings of the same fact (entityType, entityId, field) by different sources. A fact read differently by two or more sources is a conflict: it is
 * never resolved by the machine (no « most recent wins »), the record keeps its current state and a person reviews it.
 * @param {Array<{ entityType: string, entityId: string, field: string, sourceId: string, sourceUrl?: string|null, value: unknown, quote?: string|null, readAt?: string|null }>} readings
 * @returns {Array<{ key: string, entityType: string, entityId: string, field: string, publishable: false, values: any[] }>}
 */
export function detectConflicts(readings) {
  const groups = new Map();
  for (const r of readings || []) {
    if (!r?.entityType || !r?.entityId || !r?.field || !r?.sourceId) continue;
    const key = `${r.entityType}:${r.entityId}:${r.field}`;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(r);
  }
  const out = [];
  for (const [key, list] of groups) {
    const distinct = new Set(list.map((r) => normValue(r.value)));
    // the same source contradicting itself (F286: « 18 à 25 ans » then « 16 à 25 ans ») is a conflict too: what counts is the number of distinct values
    if (distinct.size < 2) continue;
    const [entityType, entityId, field] = [list[0].entityType, list[0].entityId, list[0].field];
    out.push({ key, entityType, entityId, field, publishable: false, values: list.map((r) => ({ sourceId: r.sourceId, sourceUrl: r.sourceUrl || null, value: r.value, quote: r.quote || null, readAt: r.readAt || null })) });
  }
  return out;
}

const SP_FICHE = /^[FNR]\d{2,6}$/;
export const spUrl = (id) => `https://www.service-public.gouv.fr/particuliers/vosdroits/${id}`;
/** the rights register's conflicts[] (FA-D6: official texts quoted by engineering that disagree on a condition) as readings */
export function registerReadings(register) {
  const out = [];
  for (const right of register?.rights || []) {
    for (const c of right.conflicts || []) {
      for (const s of c.sources || []) {
        out.push({ entityType: 'rule', entityId: right.id, field: c.fact, sourceId: String(s.id), sourceUrl: SP_FICHE.test(String(s.id)) ? spUrl(s.id) : (s.url || null), value: s.quote, quote: s.quote, readAt: null, note: c.note });
      }
    }
  }
  return out;
}

// ───────────── 5. rule sources changed since the review, and what they affect
/** the Service-Public fiche ids a right cites (sources[].url) */
export function ficheIdsOf(right) {
  return [...new Set((right?.sources || []).map((s) => String(s?.url || '').match(/\/(F\d{2,6}|N\d{2,6}|R\d{2,6})(?:[/?#]|$)/)?.[1]).filter(Boolean))];
}
/**
 * Rights whose official fiche changed (importantChangeAt from the DILA archive) after the date it was read for the review (pageVerifiedOn, else the
 * review date, else consultedAt). @param {any} register @param {Map<string, { importantChangeAt?: string|null }>|Record<string, any>} metas fiche id → meta
 */
export function ruleSourceChanges(register, metas) {
  const get = (id) => (metas instanceof Map ? metas.get(id) : metas?.[id]) || null;
  const out = [];
  for (const right of register?.rights || []) {
    const reviewedOn = right.expertReview?.date || right.ownerReview?.date || null;
    for (const src of right.sources || []) {
      const id = String(src.url || '').match(/\/(F\d{2,6}|N\d{2,6})(?:[/?#]|$)/)?.[1];
      const m = id ? get(id) : null;
      const changedAt = m?.importantChangeAt || null;
      const readOn = src.pageVerifiedOn || reviewedOn || src.consultedAt || null;
      if (changedAt && readOn && changedAt > readOn) out.push({ rightId: right.id, label: right.label, status: right.status, ficheId: id, sourceUrl: src.url, readOn, changedAt });
    }
  }
  return out;
}

/** the explained notice of a change (administration side; French, the reviewers' language; no personal data: counts only for the people's plans) */
export function changeNotice(change, affected) {
  const lines = [
    `La fiche officielle ${change.ficheId} (${change.sourceUrl}) a été modifiée de façon importante le ${change.changedAt}, après la date à laquelle la règle « ${change.label || change.rightId} » a été relue (${change.readOn}).`,
    `Statut de la règle : ${change.status}. Tant qu’une personne n’a pas relu la fiche, la règle reste en l’état et rien n’est publié automatiquement.`,
  ];
  const parts = [];
  if (affected?.aides?.length) parts.push(`${affected.aides.length} aide(s) citant cette fiche`);
  if (affected?.demarches?.length) parts.push(`${affected.demarches.length} démarche(s) citant cette fiche`);
  if (affected?.plans) parts.push(`${affected.plans} étape(s) de plans d’action (Mon Parcours) qui contiennent ces aides — aucune personne n’est prévenue sans décision d’un relecteur`);
  lines.push(parts.length ? `Éléments concernés : ${parts.join(' ; ')}.` : 'Aucune aide, démarche ou étape de plan ne cite cette fiche aujourd’hui.');
  lines.push('À faire : relire la fiche, mettre à jour la règle (formulaire D11) et, si le sens change, décider qui prévenir.');
  return lines.join('\n');
}

/** aides / démarches citing one of these fiches, the rules citing them, and the NUMBER of plan steps holding those aides (never who) */
export async function affectedBy(db, { ficheIds = [], rightIds = [] } = {}) {
  const ids = [...new Set(ficheIds.filter((x) => SP_FICHE.test(String(x))))];
  const like = ids.map((id) => `%/${id}`);
  const pick = async (table) => {
    if (!like.length) return [];
    const r = await db.execute(sql`SELECT id, slug, titre FROM ${sql.raw(`"${table}"`)} WHERE
      ${sql.join(like.map((p) => sql`(coalesce(source_url_exact, '') LIKE ${p} OR coalesce(source_url, '') LIKE ${p} OR coalesce(source_url_exact, '') LIKE ${p + '?%'} OR coalesce(source_url, '') LIKE ${p + '?%'})`), sql` OR `)} LIMIT 200`);
    return r.rows.map((x) => ({ id: x.id, slug: x.slug, titre: x.titre }));
  };
  const aides = await pick('Aide');
  const demarches = await pick('Demarche');
  const codes = [...aides.flatMap((a) => [`aide:${a.id}`, a.slug ? `aide:${a.slug}` : null]), ...rightIds.map((r) => `right:${r}`)].filter(Boolean);
  let plans = 0;
  if (codes.length) {
    const r = await db.execute(sql`SELECT count(*)::int AS n FROM "ParcoursItem" WHERE "itemCodes" && ${sql`ARRAY[${sql.join(codes.map((c) => sql`${c}`), sql`, `)}]::text[]`}`);
    plans = Number(r.rows[0]?.n || 0);
  }
  return { aides, demarches, rules: rightIds, plans };
}

// ───────────── review queue (the existing D22 queue: one open item per entity × reason)
/** the identity of what was found: a finding already reviewed (resolved / dismissed) is not raised again until it changes */
export const fingerprintOf = (reason, entityId, facts) => crypto.createHash('sha256').update(JSON.stringify([reason, String(entityId), facts ?? null])).digest('hex').slice(0, 32);
export async function enqueue(db, { entityType, entityId, entitySlug = null, title = null, reason, severity = 'P2', details = {}, facts = null }) {
  const id = String(entityId).slice(0, 200);
  const fingerprint = fingerprintOf(reason, id, facts);
  const seen = await db.execute(sql`SELECT 1 FROM "ReviewQueueItem" WHERE "entityType" = ${entityType} AND "entityId" = ${id} AND reason = ${reason} AND details->>'fingerprint' = ${fingerprint} LIMIT 1`);
  if (seen.rows.length) return null;
  const rows = await db.insert(ReviewQueueItem).values({ id: crypto.randomUUID(), entityType, entityId: id, entitySlug, title: title ? String(title).slice(0, 300) : null,
    reason, severity, status: 'open', details: { origin: ORIGIN, fingerprint, ...details, publicRegister: { published: false } } }).onConflictDoNothing().returning({ id: ReviewQueueItem.id });
  return rows[0]?.id || null;
}

/**
 * The pass. @param {{ db: any, now?: Date, register?: any, archiveMetas?: Map<string, any>|null, contentLimit?: number, log?: (l: string) => void }} o
 * @returns {Promise<{ sources: object, conflicts: number, courts: number, ruleChanges: number, staleContent: number, raised: number }>}
 */
export async function runSourceQuality({ db, now = new Date(), register = null, archiveMetas = null, contentLimit = 2000, log = () => {} }) {
  let raised = 0;
  const raise = async (item) => { if (await enqueue(db, item)) raised += 1; };
  // 1 + 2: the registry
  const entries = (await db.execute(sql`SELECT source_id AS "sourceId", name, status, update_frequency AS "updateFrequency", level, last_success_at AS "lastSuccessAt", successor_source_id AS "successorSourceId", trusted_domains AS "trustedDomains" FROM "SourceRegistryEntry"`)).rows;
  const fresh = entries.map((e) => sourceFreshness(e, now));
  const byFlag = fresh.reduce((m, f) => ({ ...m, [f.flag]: (m[f.flag] || 0) + 1 }), {});
  for (const f of fresh.filter((x) => x.flag === 'STALE')) {
    await raise({ entityType: 'source', entityId: f.sourceId, title: f.publisher, reason: REASONS.SOURCE_STALE, severity: 'P2', facts: { lastSuccessAt: f.lastSuccessAt },
      details: { slaDays: f.slaDays, lastSuccessAt: f.lastSuccessAt, ageDays: f.ageDays, notice: `Dernière lecture réussie il y a ${f.ageDays} jour(s) pour un délai attendu de ${f.slaDays} jour(s) : les fiches qui en dépendent gardent leur état, à vérifier.` } });
  }
  for (const e of entries.filter((x) => x.successorSourceId)) {
    const c = successorChain(entries, e.sourceId);
    if (c.problem) await raise({ entityType: 'source', entityId: e.sourceId, title: e.name, reason: REASONS.SOURCE_SUCCESSOR, severity: 'P1', facts: c.chain, details: { chain: c.chain, problem: c.problem, notice: `La source a été remplacée, mais la chaîne de remplacement ne mène pas à une source active (${c.problem}) : ${c.chain.join(' → ')}.` } });
  }
  // 3: conflicting official readings of a rule
  const conflicts = register ? detectConflicts(registerReadings(register)) : [];
  for (const c of conflicts) {
    const right = (register.rights || []).find((r) => r.id === c.entityId);
    await raise({ entityType: 'rule', entityId: `${c.entityId}#${c.field}`, title: right?.label || c.entityId, reason: REASONS.SOURCE_CONFLICT, severity: 'P1', facts: c.values.map((v) => [v.sourceId, v.value]),
      details: { field: c.field, values: c.values, publishable: false, notice: `Les textes officiels ne disent pas la même chose pour « ${c.field} » : ${c.values.map((v) => `${v.sourceId} « ${v.value} »`).join(' ; ')}. Aucune lecture automatique ne tranche : « à vérifier auprès de l’organisme compétent » jusqu’à la décision d’un expert.` } });
  }
  // 4: records whose source is a court / appeal decision
  let courts = 0;
  for (const kind of ['Aide', 'Demarche']) {
    const r = await db.execute(sql`SELECT id, slug, titre, coalesce(source_url_exact, source_url) AS url FROM ${sql.raw(`"${kind}"`)} WHERE coalesce(source_url_exact, source_url, '') ~* '(legifrance\\.gouv\\.fr/(juri|ceta|constit)|courdecassation\\.fr|conseil-etat\\.fr|conseil-constitutionnel\\.fr|cours-appel|tribunal|cnda\\.fr)' LIMIT 200`);
    for (const row of r.rows.filter((x) => requiresExpertReview(x.url))) {
      courts += 1;
      await raise({ entityType: kind.toLowerCase(), entityId: row.id, entitySlug: row.slug, title: row.titre, reason: REASONS.COURT_SOURCE_EXPERT_REVIEW, severity: 'P1', facts: row.url,
        details: { sourceUrl: row.url, category: 'COURT_DECISION', notice: 'La source de cette fiche est une décision de justice : elle n’est jamais une autorité automatique (portée d’une décision à apprécier par un juriste). Relecture experte requise.' } });
    }
  }
  // 5: rule sources changed since their review
  const changes = register && archiveMetas ? ruleSourceChanges(register, archiveMetas) : [];
  for (const ch of changes) {
    const affected = await affectedBy(db, { ficheIds: [ch.ficheId], rightIds: [ch.rightId] });
    await raise({ entityType: 'rule', entityId: `${ch.rightId}@${ch.ficheId}`, title: ch.label, reason: REASONS.RULE_SOURCE_CHANGED, severity: 'P1', facts: [ch.changedAt, ch.readOn],
      details: { change: ch, affected: { aides: affected.aides.map((a) => a.id), demarches: affected.demarches.map((d) => d.id), rules: affected.rules, plans: affected.plans }, notice: changeNotice(ch, affected) } });
  }
  // 2 (content side): verified records past their publisher's SLA + margin — by the host of their source
  let staleContent = 0;
  const hostEntry = (url) => { let h = ''; try { h = new URL(String(url)).hostname.toLowerCase(); } catch { return null; } return entries.find((e) => (e.trustedDomains || []).some((d) => h === d || h.endsWith(`.${d}`))) || null; };
  for (const kind of ['Aide', 'Demarche']) {
    const r = await db.execute(sql`SELECT id, slug, titre, date_verification, coalesce(source_url_exact, source_url) AS url FROM ${sql.raw(`"${kind}"`)} WHERE verification_status = 'VERIFIED' AND date_verification IS NOT NULL ORDER BY date_verification ASC LIMIT ${contentLimit}`);
    for (const row of r.rows) {
      const e = hostEntry(row.url);
      const f = contentFreshness(row, e, now);
      if (f.flag !== 'STALE') continue;
      staleContent += 1;
      await raise({ entityType: kind.toLowerCase(), entityId: row.id, entitySlug: row.slug, title: row.titre, reason: REASONS.SOURCE_STALE, severity: 'P2', facts: { verifiedAt: new Date(row.date_verification).toISOString() },
        details: { publisher: e?.sourceId || null, limitDays: f.limitDays, ageDays: f.ageDays, notice: `Fiche vérifiée il y a ${f.ageDays} jour(s) ; délai attendu pour cet éditeur : ${f.limitDays} jour(s).` } });
    }
  }
  const summary = { sources: { total: entries.length, ...byFlag }, conflicts: conflicts.length, courts, ruleChanges: changes.length, staleContent, raised };
  log(`QUALITY ${JSON.stringify(summary)}`);
  return summary;
}

// ───────────── public register of official-information contradictions (OPP-24): reviewed, non-personal, admin publishes / unpublishes
export const REGISTER_REASONS = Object.freeze([REASONS.SOURCE_CONFLICT, REASONS.RULE_SOURCE_CHANGED]);
const PUBLIC_ENTITY_TYPES = new Set(['rule', 'source', 'aide', 'demarche']);
/** why an item cannot be put in the public register, or null @param {any} item @param {string} publicText */
export function publicationRefusal(item, publicText) {
  if (!item) return 'NOT_FOUND';
  if (!REGISTER_REASONS.includes(item.reason)) return 'NOT_A_CONTRADICTION';
  if (!PUBLIC_ENTITY_TYPES.has(item.entityType)) return 'NOT_PUBLIC_ENTITY';   // a place may be a person (individual entrepreneur): never in the register
  if (!item.details?.review?.by || !item.details?.review?.at) return 'NOT_REVIEWED';
  const text = String(publicText || '').trim();
  if (text.length < 30 || text.length > 1200) return 'PUBLIC_TEXT_LENGTH';
  if (containsIdentifiers(text)) return 'PERSONAL_DATA';
  if (/\b(fraude|escroc|mensonge|menteur|incompétent|scandale)\b/i.test(text)) return 'NOT_NEUTRAL';   // facts about texts, never about people or bodies' honesty
  if (/(vous avez droit|vous êtes éligible|vous recevrez)/i.test(text)) return 'ENTITLEMENT_CLAIM';
  return null;
}
/** what the public sees of one published entry: the reviewed text, the official sources, the dates and the status — never the internal evidence */
export function publicEntry(item) {
  const p = item.details?.publicRegister || {};
  const sources = (item.details?.values || []).map((v) => v.sourceUrl).concat(item.details?.change?.sourceUrl || []).filter((u) => /^https:\/\//.test(String(u || '')));
  return { id: item.id, subject: item.title || null, kind: item.reason === REASONS.SOURCE_CONFLICT ? 'CONTRADICTION' : 'SOURCE_CHANGED', text: p.text, publisher: p.publisher || null,
    officialSources: [...new Set(sources)], status: ['resolved', 'dismissed'].includes(String(item.status).toLowerCase()) ? 'RESOLVED' : 'UNDER_REVIEW', resolution: p.resolution || null,
    publishedAt: p.publishedAt || null, updatedAt: item.updatedAt ? new Date(item.updatedAt).toISOString() : null };
}

export async function listQuality(db, { status = 'open', limit = 100 } = {}) {
  const r = await db.execute(sql`SELECT * FROM "ReviewQueueItem" WHERE details->>'origin' = ${ORIGIN} AND (${status} = 'all' OR lower(status) = ${status}) ORDER BY "createdAt" DESC LIMIT ${Math.min(200, Math.max(1, limit))}`);
  return r.rows;
}
export async function listPublicRegister(db) {
  const r = await db.execute(sql`SELECT id, title, reason, status, details, "updatedAt" FROM "ReviewQueueItem" WHERE details->>'origin' = ${ORIGIN} AND (details->'publicRegister'->>'published') = 'true' ORDER BY "updatedAt" DESC LIMIT 200`);
  return r.rows.map(publicEntry);
}

const audit = (db, admin, action, id, details) => db.insert(AuditLog).values({ action, actor: admin.email, actor_id: admin.email, entity: 'ReviewQueueItem', entity_id: id, details, ip_hash: 'ADMIN_MFA' });

/** a named administrator reviews an item: resolved / dismissed with a stated note (≥ 10 characters); the decision is journalised */
export async function reviewItem(db, id, { decision, note }, admin) {
  if (!['resolved', 'dismissed'].includes(decision)) return { ok: false, status: 400, code: 'INVALID_DECISION' };
  const text = String(note || '').trim();
  if (text.length < 10) return { ok: false, status: 400, code: 'NOTE_REQUIRED' };
  return db.transaction(async (tx) => {
    const [item] = (await tx.execute(sql`SELECT * FROM "ReviewQueueItem" WHERE id = ${String(id)} AND details->>'origin' = ${ORIGIN} FOR UPDATE`)).rows;
    if (!item) return { ok: false, status: 404, code: 'NOT_FOUND' };
    if (String(item.status).toLowerCase() !== 'open') return { ok: false, status: 409, code: 'NOT_OPEN' };
    const details = { ...item.details, review: { by: admin.email, at: new Date().toISOString(), decision, note: text.slice(0, 1000) } };
    await tx.update(ReviewQueueItem).set({ status: decision, details }).where(and(eq(ReviewQueueItem.id, item.id)));
    await audit(tx, admin, 'SOURCE_QUALITY_REVIEWED', item.id, { reason: item.reason, decision, from: item.status });
    return { ok: true, status: 200, id: item.id, decision };
  });
}

/** publish / unpublish an entry of the public contradiction register (reviewed items only; neutral, non-personal text written by the administrator) */
export async function setPublication(db, id, { publish, text, publisher, resolution }, admin) {
  return db.transaction(async (tx) => {
    const [item] = (await tx.execute(sql`SELECT * FROM "ReviewQueueItem" WHERE id = ${String(id)} AND details->>'origin' = ${ORIGIN} FOR UPDATE`)).rows;
    if (!item) return { ok: false, status: 404, code: 'NOT_FOUND' };
    const prev = item.details?.publicRegister || { published: false };
    let next;
    if (publish) {
      const why = publicationRefusal(item, text);
      if (why) return { ok: false, status: 422, code: why };
      const pub = String(publisher || '').trim().slice(0, 200);
      const res = String(resolution || '').trim().slice(0, 600);
      if ((pub && containsIdentifiers(pub)) || (res && containsIdentifiers(res))) return { ok: false, status: 422, code: 'PERSONAL_DATA' };
      next = { published: true, text: String(text).trim(), publisher: pub || null, resolution: res || null, publishedAt: new Date().toISOString(), publishedBy: admin.email };
    } else {
      next = { ...prev, published: false, unpublishedAt: new Date().toISOString(), unpublishedBy: admin.email };
    }
    await tx.update(ReviewQueueItem).set({ details: { ...item.details, publicRegister: next } }).where(eq(ReviewQueueItem.id, item.id));
    await audit(tx, admin, publish ? 'CONTRADICTION_REGISTER_PUBLISHED' : 'CONTRADICTION_REGISTER_UNPUBLISHED', item.id, { reason: item.reason });
    return { ok: true, status: 200, id: item.id, published: Boolean(publish) };
  });
}

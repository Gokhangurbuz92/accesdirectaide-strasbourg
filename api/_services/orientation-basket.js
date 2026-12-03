// @ts-nocheck
/**
 * R18 (R31) — ADA Pro « Sélections d'orientation »: a professional's working basket of VERIFIED public records (aides, démarches, lieux d'accueil) organized around
 * a person's needs, with why each item is suggested, its official source and verification date, a follow-up mark and a printable summary.
 *
 * What it is not:
 *   - an eligibility decision: every summary says that only the organization in charge decides;
 *   - a copy of a dossier: a basket holds references and codes; the label and the professional's free-text reasons (which may describe a situation) are sealed;
 *   - a new sharing channel: a summary reaches the person only as a citizen-visible note on a case the organization holds under the person's grant
 *     (pro-cases.addNote: same consent, same access rule, same closed-case rule). P16 (public guided orientation) and R09 (referral to another organization)
 *     stay where they are: a basket can be the starting point of a referral, it never replaces one.
 * Access: the author and the organization's administrators (as for cases), active members only. Each read re-reads the public catalogue with the D-5 rule
 * (publicVisibility.visibleSql): an item that is no longer public is shown as such and left out of any summary.
 *
 * R12 P8-SEL (owner decision 02/12/2026, D-2026-12-02-01, « Sélections » § 2) — three usage contexts, chosen at creation and never changed (migration 0071):
 *   RESOURCE    a general thematic collection (every catalogue domain, health and disability included): no person, no case link, no transmission;
 *               structured reasons only; a label that carries contact data or an identifier is refused (LABEL_IDENTIFYING), and one that designates a
 *               person — civility + name or initial, a common first name, « fils de Mme K. », « Famille Dupont » — too (LABEL_PERSON, src/lib/personReference.js; R12 SEL2);
 *   INDIVIDUAL  an ordinary unlinked preparation: a sensitive need code (SANTE, HANDICAP, AUTONOMIE, SEJOUR), a record whose categories (CATEGORY_SENSITIVITY
 *               HIGH flags, R12 SEL2) or title (health words + the platform lexicon, sensitiveText) imply
 *               health / disability / autonomy / residence status, a COMBINATION of references or codes that implies one, or a label naming a health
 *               condition is refused (SENSITIVE_REQUIRES_PROTECTED); the same LABEL_IDENTIFYING / LABEL_PERSON rules as RESOURCE; structured reasons only (no free text in ordinary infrastructure);
 *   PROTECTED   everything allowed; the label and the free-text reasons are sealed by the protected-record mechanism (pro-protected-records sealSelection,
 *               purpose « case-note », context « basket:<id> »), like the case notes; usable only while the protected case work is available
 *               (pro.case_management AND its own switch pro.selections_protected open — R12 AIPD review 03/12/2026 —, protected records available;
 *               HDS narrative mode: free text refused, NARRATIVE_AT_HDS). Linking a case, transmitting, reading and listing its label need it.
 * Retention (retention-policy ORIENTATION_BASKET_*): lastUsedAt is renewed by SUBSTANTIVE actions only (create, update, add, item, remove, link, share,
 * confirm_need) — never by a read; archivedAt is set on archiving and cleared on reopening. A linked basket follows its case: deleted with the case
 * (0071 ON DELETE CASCADE) or when the organisation loses access to it (shredUnreachableLinkedBaskets, called by every access-withdrawal path).
 * Every substantive action leaves a ProAuditLog row (codes and ids only).
 */
import crypto from 'node:crypto';
import { sql } from 'drizzle-orm';
import { db as defaultDb } from '../../src/db/index.js';
import { BASKET_MODES, FOLLOW_UPS, ITEM_KINDS, ORIENTATION_NEEDS, REASON_CODES, SENSITIVE_NEED_CODES, needLabel, needsOfCategories, sensitiveNeedsOfCategories } from '../../src/config/orientationNeeds.js';
import { visibleSql } from '../lib/publicVisibility.js';
import { activeMemberSql, caseRecordAccessSql } from '../_utils/share-access.js';
import { openText, purposeOfSealed, sealText } from '../lib/data-keys.js';
import { PROTECTED_SELECTIONS_CAPABILITY, capabilityOpen, closedCapabilityOfRoute } from '../_utils/capabilities.js';
import { addNote, isAdmin } from './pro-cases.js';
import { NARRATIVE_AT_HDS, NARRATIVE_AT_HDS_MESSAGE, NARRATIVE_REFUSED, NARRATIVE_REFUSED_MESSAGE, narrativeState } from './casework-narrative.js';
import { proProtectedRecords, protectedRecordsRefusal } from './pro-protected-records.js';
import { HEALTH, PII } from './pilot-measures.js';
import { RETENTION_POLICY, policyDays } from './retention-policy.js';
import { personReference } from '../../src/lib/personReference.js';
import { sensitiveTextCategories } from '../lib/parcours-sensitivity.js';

export const MAX_ITEMS = 30;
export const MAX_ACTIVE_BASKETS = 50;
export const MODES = Object.freeze(Object.keys(BASKET_MODES));
export const SENSITIVE_REQUIRES_PROTECTED = 'SENSITIVE_REQUIRES_PROTECTED';
export const SENSITIVE_MESSAGE = 'Cette sélection n’est pas protégée : elle ne peut pas contenir de besoin, de fiche ou de combinaison d’informations qui révèle une situation de santé, '
  + 'de handicap, d’autonomie ou de droit au séjour, ou une autre situation sensible (violences subies, justice pénale, mesure de protection, protection de l’enfance, '
  + 'vie sexuelle, addiction, discrimination). Pour une situation individuelle nécessitant des données protégées, utilisez le parcours sécurisé prévu à cet effet (sélection protégée).';
export const PROTECTED_PATH_UNAVAILABLE = 'PROTECTED_PATH_UNAVAILABLE';
export const PROTECTED_PATH_MESSAGE = 'Les sélections protégées ne sont pas disponibles sur ce service : le parcours sécurisé (dossiers suivis, stockage protégé) n’est pas ouvert. '
  + 'Rien n’a été lu ni enregistré.';
/** R12 SEL2 (AIPD P8-SEL § 14 risk 1): the working name of an unprotected selection designates a person (src/lib/personReference.js) */
export const LABEL_PERSON = 'LABEL_PERSON';
export const LABEL_PERSON_MESSAGE = 'Le nom de la sélection semble désigner une personne (civilité, prénom, nom, initiale ou lien familial). Dans une sélection non protégée, '
  + 'donnez un nom générique qui décrit le besoin, par exemple « Premier entretien logement » ou « Budget et dettes — mars ».';
export const ALREADY_SHARED = 'ALREADY_SHARED';
export const SHARE_AT_HDS = 'SHARE_AT_HDS';
export const SHARE_AT_HDS_MESSAGE = 'La transmission se fait ici par une note de suivi, et les notes sont conservées chez l’hébergeur certifié pour les données de santé : '
  + 'cette transmission n’est pas encore disponible depuis les sélections. Imprimez le récapitulatif ou rédigez la note depuis le dossier.';
const NEED_CODES = ORIENTATION_NEEDS.map((n) => n.code);
const KINDS = Object.keys(ITEM_KINDS);
const bad = (code, message, status = 400) => ({ ok: false, status, code, message });
const notFound = () => bad('not_found', 'Sélection introuvable.', 404);
const clean = (s, max) => String(s ?? '').replace(/\s+/g, ' ').trim().slice(0, max);
const codes = (list) => [...new Set((Array.isArray(list) ? list : []).map(String).filter((c) => NEED_CODES.includes(c)))];
export const modeOf = (row) => (MODES.includes(row?.mode) ? row.mode : 'INDIVIDUAL');

/** a label or text that identifies a person: an e-mail, a phone number, a long identifier, or a dossier-like number (6+ digits) */
const IDENTIFYING = [...PII, /\b\d{6,}\b/];
export const identifying = (text) => IDENTIFYING.some((re) => re.test(String(text || '')));

export { PROTECTED_SELECTIONS_CAPABILITY };
/**
 * Whether the protected path is available now: pro.case_management open (the same predicate as the router for pro/cases) AND the dedicated context-C
 * switch pro.selections_protected open (neither opens the other), and the narrative store usable (LAB: protected records; deployed: the HDS narrative
 * mode, where free text is refused, or a refusal). @param {Record<string, string | undefined>} [env]
 * @returns {{ ok: true, narrative: 'sealed-row' | 'hds' } | { ok: false, refusal: any }}
 */
export function protectedPath(env = process.env) {
  const closed = closedCapabilityOfRoute('pro/cases', env) || (capabilityOpen(PROTECTED_SELECTIONS_CAPABILITY, env) ? null : PROTECTED_SELECTIONS_CAPABILITY);
  if (closed) return { ok: false, refusal: { ...bad(PROTECTED_PATH_UNAVAILABLE, PROTECTED_PATH_MESSAGE, 503), capability: closed } };
  const n = narrativeState(env);
  if (n.mode === 'refused') return { ok: false, refusal: bad(NARRATIVE_REFUSED, NARRATIVE_REFUSED_MESSAGE, 503) };
  if (n.mode === 'sealed-row' && !proProtectedRecords.state().ok) return { ok: false, refusal: protectedRecordsRefusal() };
  return { ok: true, narrative: n.mode };
}

// the private JSON ({ label, reasons }) — ordinary seal for RESOURCE / INDIVIDUAL, protected-record seal for PROTECTED (none at all in HDS narrative mode)
const sealPlain = (id, data) => sealText(JSON.stringify(data), { purpose: 'orientation-basket', context: `basket:${id}` });
const sealPriv = (mode, id, data) => (mode === 'PROTECTED' ? proProtectedRecords.sealSelection(id, JSON.stringify(data)) : sealPlain(id, data));
function openPriv(row) {
  try {
    const v = row.privateEncrypted;
    const text = purposeOfSealed(v) === 'case-note' ? proProtectedRecords.openSelection(row.id, v) : openText(v, { purpose: 'orientation-basket', context: `basket:${row.id}` });
    return JSON.parse(text || '{}');
  } catch { return {}; }
}
const defaultLabel = (mode) => (mode === 'PROTECTED' ? 'Sélection protégée' : mode === 'RESOURCE' ? 'Collection de ressources' : 'Sélection');

/** the public catalogue, one query per kind (D-5 rule; lab mode shows the labelled fixtures, never in production) */
const CATALOGUE = {
  aide: { table: 'Aide', alias: 'a', title: sql`COALESCE(a.title, a.titre)`, summary: sql`COALESCE(a.description, a.cest_quoi)`, cats: sql`ARRAY[a.categorie]`, path: '/aides/' },
  demarche: { table: 'Demarche', alias: 'd', title: sql`d.titre`, summary: sql`d.description_courte`, cats: sql`ARRAY[d.categorie]`, path: '/demarches/' },
  structure: { table: 'Structure', alias: 's', title: sql`s.nom`, summary: sql`s.description_courte`, cats: sql`s.categories_aidees`, path: '/structures/', place: sql`s.ville` },
};
function selectFrom(kind, where, limit) {
  const k = CATALOGUE[kind];
  return sql`SELECT ${sql.raw(`'${kind}'`)} AS kind, ${sql.raw(k.alias)}.id, ${sql.raw(k.alias)}.slug, ${k.title} AS title, ${k.summary} AS summary, ${k.cats} AS categories,
      ${k.place ?? sql`NULL::text`} AS place, COALESCE(NULLIF(btrim(${sql.raw(k.alias)}.source_url_exact), ''), ${sql.raw(k.alias)}.source_url) AS "sourceUrl", ${sql.raw(k.alias)}.date_verification AS "verifiedAt"
    FROM ${sql.raw(`"${k.table}" ${k.alias}`)} WHERE ${visibleSql(kind, { alias: k.alias })} AND ${where} LIMIT ${limit}`;
}
/** a catalogue record implies a sensitive situation: its categories (or their combination) or its title (health / disability words) */
/** a text (record title, working label) that names a sensitive situation: the health words, or the platform lexicon (api/lib/parcours-sensitivity.js: health,
 * disability, addiction, residence status, penal justice, legal protection, sexual life, violence; « assurance maladie », « complémentaire santé » neutral) — R12 SEL2 */
export const sensitiveText = (text) => HEALTH.test(String(text || '')) || sensitiveTextCategories(String(text || '')).length > 0;
export const recordSensitive = (r) => sensitiveNeedsOfCategories((r.categories || []).filter(Boolean)).length > 0 || sensitiveText(r.title);
const publicItem = (r) => ({ kind: r.kind, refId: r.id, title: r.title, summary: r.summary ? clean(r.summary, 220) : null, place: r.place || null, path: `${CATALOGUE[r.kind].path}${r.slug || r.id}`,
  sourceUrl: r.sourceUrl || null, verifiedAt: r.verifiedAt, needs: needsOfCategories((r.categories || []).filter(Boolean)), categories: (r.categories || []).filter(Boolean),
  sensitive: recordSensitive(r) });

/**
 * Everything that makes a selection sensitive, from the explicit need codes, each record, the COMBINATION of the records' categories with the chosen needs'
 * terms, and the label. An empty list = compatible with an INDIVIDUAL selection. Never a decision about the person; a refusal points to the secure path.
 * @param {{ needCodes?: string[], items?: Array<{ categories?: string[], title?: string }>, label?: string }} input @returns {string[]}
 */
export function sensitivityOf({ needCodes = [], items = [], label = '' } = {}) {
  const out = new Set();
  for (const c of needCodes) if (SENSITIVE_NEED_CODES.includes(c)) out.add(c);
  for (const i of items) {
    for (const n of sensitiveNeedsOfCategories(i.categories || [])) out.add(n);
    if (sensitiveText(i.title)) out.add('SENSITIVE_RECORD');
  }
  const needTerms = needCodes.flatMap((c) => ORIENTATION_NEEDS.find((n) => n.code === c)?.terms || []);
  for (const n of sensitiveNeedsOfCategories([...items.flatMap((i) => i.categories || []), ...needTerms])) out.add(n);
  if (label && sensitiveText(label)) out.add('SENSITIVE_LABEL');
  return [...out];
}
const sensitiveRefusal = (found) => ({ ...bad(SENSITIVE_REQUIRES_PROTECTED, SENSITIVE_MESSAGE, 422), found });

/** the label rule of each mode; returns { ok, label } or a refusal */
function checkLabel(mode, raw, narrative) {
  const label = clean(raw, 80);
  if (mode === 'PROTECTED' && narrative === 'hds') {
    return label ? bad(NARRATIVE_AT_HDS, NARRATIVE_AT_HDS_MESSAGE, 422) : { ok: true, label: '' };
  }
  if (label.length < 2) return bad('INVALID_LABEL', 'Donnez un nom à la sélection (2 à 80 caractères), sans nom de personne.');
  if (mode !== 'PROTECTED' && identifying(label)) {
    return bad('LABEL_IDENTIFYING', 'Le nom de la sélection ne doit contenir ni adresse e-mail, ni numéro de téléphone, ni numéro de dossier ou d’identification.');
  }
  // the rule names what was recognised; the label itself is never echoed back nor logged
  if (mode !== 'PROTECTED' && personReference(label)) return bad(LABEL_PERSON, LABEL_PERSON_MESSAGE);
  if (mode === 'INDIVIDUAL' && sensitivityOf({ label }).length) return sensitiveRefusal(['SENSITIVE_LABEL']);
  return { ok: true, label };
}

/** a structured reason code (any mode) and a free-text reason (PROTECTED only, sealed) */
function checkReason(mode, input, narrative) {
  const reasonCode = input?.reasonCode ? String(input.reasonCode) : null;
  if (reasonCode && !REASON_CODES[reasonCode]) return bad('INVALID_REASON', 'Motif inconnu.');
  const reason = clean(input?.reason, 280);
  if (reason && mode !== 'PROTECTED') {
    return bad('FREE_TEXT_REQUIRES_PROTECTED', 'Dans une sélection non protégée, choisissez un motif dans la liste : le texte libre n’est possible que dans une sélection protégée.');
  }
  if (reason && narrative === 'hds') return bad(NARRATIVE_AT_HDS, NARRATIVE_AT_HDS_MESSAGE, 422);
  return { ok: true, reasonCode, reason };
}

async function member(ctx, db) {
  return (await db.execute(sql`SELECT 1 AS ok WHERE ${activeMemberSql(ctx)}`)).rows.length > 0;
}
/**
 * R12 P8-SEL (owner, Decision 5: « recheck authorisation at execution time »): a basket linked to a case is open to the caller only while the caller may open
 * that case RIGHT NOW — the case-record predicate of pro-cases (grant not revoked, referral grant not lapsed, no art. 18 restriction, active membership,
 * assignment rule). Otherwise it is « not found ». (alias b)
 */
const linkedAccessSql = (ctx) => sql`(b."caseId" IS NULL OR EXISTS (SELECT 1 FROM "ProCase" lc WHERE lc.id = b."caseId" AND lc."structureId" = ${ctx.structureId}
  AND ${caseRecordAccessSql(sql`lc."sharedDiagnosticId"`, ctx)}))`;
async function load(id, ctx, db) {
  const [row] = (await db.execute(sql`SELECT b.*, b."updatedAt"::text AS stamp FROM "ProOrientationBasket" b WHERE b.id = ${String(id || '')} AND b."structureId" = ${ctx.structureId}
    AND (${isAdmin(ctx)} OR b."ownerProUserId" = ${ctx.userId}) AND ${activeMemberSql(ctx)} AND ${linkedAccessSql(ctx)}`)).rows;
  return row || null;
}

/** ProAuditLog — the structure's journal (365 days, PRO_AUDIT_LOG_DAYS): codes and ids only, never a label, a reason or a keyword */
async function audit(db, ctx, action, basketId, metadata = {}) {
  try {
    await db.execute(sql`INSERT INTO "ProAuditLog" (id, "proUserId", action, "entityType", "entityId", metadata, "structureId")
      VALUES (${crypto.randomUUID()}, ${ctx.userId}, ${action}, 'ProOrientationBasket', ${basketId}, ${JSON.stringify(metadata)}::jsonb, ${ctx.structureId})`);
  } catch { /* the journal never blocks the action */ }
}

/** Search the verified catalogue (titles and summaries, accents ignored), optionally narrowed to the needs' categories. POST only (keywords never in a URL). */
export async function searchCatalogue(ctx, { q = '', kinds = KINDS, needCodes = [] } = {}, db = defaultDb) {
  if (!(await member(ctx, db))) return bad('forbidden', 'Accès refusé.', 403);
  const term = clean(q, 80);
  if (term.length < 2) return { ok: true, status: 200, results: [] };
  const like = `%${term.replace(/[\\%_]/g, (m) => `\\${m}`)}%`;
  const wanted = (Array.isArray(kinds) ? kinds : [kinds]).filter((k) => KINDS.includes(k));
  const results = [];
  for (const kind of wanted.length ? wanted : KINDS) {
    const k = CATALOGUE[kind];
    const match = sql`(unaccent(lower(${k.title})) LIKE unaccent(lower(${like})) OR unaccent(lower(COALESCE(${k.summary}, ''))) LIKE unaccent(lower(${like})))`;
    for (const r of (await db.execute(selectFrom(kind, match, 12))).rows) results.push(publicItem(r));
  }
  const needs = codes(needCodes);
  // items matching a chosen need come first; the search never hides a verified record because its category is missing
  results.sort((a, b) => Number(b.needs.some((n) => needs.includes(n))) - Number(a.needs.some((n) => needs.includes(n))) || String(a.title).localeCompare(String(b.title), 'fr'));
  return { ok: true, status: 200, results };
}

/** why an item is in the basket, from the needs chosen and the item's own categories (never an eligibility statement) */
export function whyText(item, needCodes, reason) {
  const matched = (item.needs || []).filter((n) => needCodes.includes(n));
  const cats = (item.categories || []).join(', ');
  const base = matched.length
    ? `Correspond au besoin ${matched.map((n) => `« ${needLabel(n)} »`).join(' et ')}${cats ? ` (catégorie de la fiche : ${cats})` : ''}.`
    : `Ajouté par la ou le professionnel ; la catégorie de la fiche${cats ? ` (${cats})` : ''} ne correspond à aucun des besoins choisis.`;
  return reason ? `${base} Motif indiqué : ${reason}` : base;
}

async function resolveItems(items, db) {
  const found = new Map();
  for (const kind of KINDS) {
    const ids = items.filter((i) => i.kind === kind).map((i) => i.refId);
    if (!ids.length) continue;
    const alias = CATALOGUE[kind].alias;
    for (const r of (await db.execute(selectFrom(kind, sql`${sql.raw(alias)}.id IN (${sql.join(ids.map((x) => sql`${x}`), sql`, `)})`, MAX_ITEMS))).rows) found.set(`${kind}:${r.id}`, publicItem(r));
  }
  return found;
}

async function view(row, db, ctx) {
  const mode = modeOf(row);
  const priv = openPriv(row);
  const items = Array.isArray(row.items) ? row.items : [];
  const found = await resolveItems(items, db);
  const needCodes = row.needCodes || [];
  return {
    id: row.id, mode, label: priv.label || defaultLabel(mode), needCodes, needs: needCodes.map((c) => ({ code: c, label: needLabel(c) })), caseId: row.caseId, status: row.status,
    sharedAt: row.sharedAt, createdAt: row.createdAt, updatedAt: row.updatedAt, lastUsedAt: row.lastUsedAt || null, archivedAt: row.archivedAt || null, mine: row.ownerProUserId === ctx?.userId,
    items: items.map((i) => {
      const pub = found.get(`${i.kind}:${i.refId}`);
      const reason = priv.reasons?.[i.key] || '';
      const reasonCode = REASON_CODES[i.reasonCode] ? i.reasonCode : null;
      const shownReason = reason || (reasonCode ? REASON_CODES[reasonCode] : '');
      const base = { key: i.key, kindLabel: ITEM_KINDS[i.kind], followUp: i.followUp, followUpLabel: FOLLOW_UPS[i.followUp], reason, reasonCode, addedAt: i.addedAt };
      return pub
        ? { ...base, ...pub, why: whyText(pub, needCodes, shownReason), stillPublic: true }
        : { ...base, kind: i.kind, refId: i.refId, stillPublic: false, why: 'Cette fiche n’est plus publiée (retirée ou plus vérifiée) : elle ne figure plus dans le récapitulatif.' };
    }),
  };
}

export async function listBaskets(ctx, { status = 'ACTIVE' } = {}, db = defaultDb, env = process.env) {
  if (!(await member(ctx, db))) return bad('forbidden', 'Accès refusé.', 403);
  // a PROTECTED selection's sealed working label is opened only while the protected path is available; otherwise the row is listed without it (locked),
  // so that it can still be deleted
  const protectedOpen = protectedPath(env).ok;
  const labelOf = (r) => (modeOf(r) === 'PROTECTED' && !protectedOpen ? defaultLabel('PROTECTED') : openPriv(r).label || defaultLabel(modeOf(r)));
  const rows = (await db.execute(sql`SELECT b.* FROM "ProOrientationBasket" b WHERE b."structureId" = ${ctx.structureId} AND b.status = ${status === 'ARCHIVED' ? 'ARCHIVED' : 'ACTIVE'}
    AND (${isAdmin(ctx)} OR b."ownerProUserId" = ${ctx.userId}) AND ${linkedAccessSql(ctx)} ORDER BY b."updatedAt" DESC LIMIT 100`)).rows;
  return { ok: true, status: 200, baskets: rows.map((r) => ({ id: r.id, mode: modeOf(r), label: labelOf(r), needCodes: r.needCodes || [], itemCount: (r.items || []).length,
    caseId: r.caseId, sharedAt: r.sharedAt, updatedAt: r.updatedAt, lastUsedAt: r.lastUsedAt || null, mine: r.ownerProUserId === ctx.userId,
    ...(modeOf(r) === 'PROTECTED' && !protectedOpen ? { locked: PROTECTED_PATH_UNAVAILABLE } : {}) })),
  needs: ORIENTATION_NEEDS.map(({ code, label }) => ({ code, label })), followUps: FOLLOW_UPS, modes: BASKET_MODES, reasons: REASON_CODES };
}

/** a PROTECTED basket is opened only while the protected path is available (a read included) */
const protectedGate = (row, env) => {
  if (modeOf(row) !== 'PROTECTED') return { ok: true, narrative: null };
  return protectedPath(env);
};

export async function getBasket(id, ctx, db = defaultDb, env = process.env) {
  const row = await load(id, ctx, db);
  if (!row) return notFound();
  const gate = protectedGate(row, env);
  if (!gate.ok) return gate.refusal;
  return { ok: true, status: 200, basket: await view(row, db, ctx) };
}

export async function createBasket(ctx, input, db = defaultDb, env = process.env) {
  const mode = String(input?.mode || '');
  if (!MODES.includes(mode)) return bad('INVALID_MODE', 'Choisissez le type de sélection : collection de ressources, préparation ordinaire ou sélection protégée.');
  let narrative = null;
  if (mode === 'PROTECTED') {   // refused before any database access while the protected path is closed
    const p = protectedPath(env);
    if (!p.ok) return p.refusal;
    narrative = p.narrative;
  }
  if (!(await member(ctx, db))) return bad('forbidden', 'Accès refusé.', 403);
  const lab = checkLabel(mode, input?.label, narrative);
  if (lab.ok === false) return lab;
  const needCodes = codes(input?.needCodes);
  if (mode === 'INDIVIDUAL') { const found = sensitivityOf({ needCodes }); if (found.length) return sensitiveRefusal(found); }
  const [{ n }] = (await db.execute(sql`SELECT count(*)::int AS n FROM "ProOrientationBasket" WHERE "structureId" = ${ctx.structureId} AND "ownerProUserId" = ${ctx.userId} AND status = 'ACTIVE'`)).rows;
  if (n >= MAX_ACTIVE_BASKETS) return bad('TOO_MANY', `Vous avez déjà ${MAX_ACTIVE_BASKETS} sélections en cours : archivez-en une d’abord.`, 409);
  const id = crypto.randomUUID();
  const priv = narrative === 'hds' ? sealPlain(id, {}) : sealPriv(mode, id, { label: lab.label, reasons: {} });
  await db.execute(sql`INSERT INTO "ProOrientationBasket" (id, "structureId", "ownerProUserId", "needCodes", items, "privateEncrypted", mode, "lastUsedAt", "createdAt", "updatedAt")
    VALUES (${id}, ${ctx.structureId}, ${ctx.userId}, ${needsArray(needCodes)}, '[]'::jsonb, ${priv}, ${mode}, now(), now(), now())`);
  await audit(db, ctx, 'SELECTION_CREATED', id, { mode, needCount: needCodes.length });
  return { ok: true, status: 201, basket: await view(await load(id, ctx, db), db, ctx) };
}

/**
 * every write is a compare-and-set on updatedAt: two tabs cannot silently overwrite each other. A substantive write renews lastUsedAt (retention anchor)
 * and leaves an audit row.
 */
async function write(row, patch, ctx, db, action, metadata = {}) {
  const rows = (await db.execute(sql`UPDATE "ProOrientationBasket" SET ${sql.join(Object.entries(patch).map(([k, v]) => sql`${sql.raw(`"${k}"`)} = ${v}`), sql`, `)}, "updatedAt" = now(), "lastUsedAt" = now()
    WHERE id = ${row.id} AND "updatedAt"::text = ${row.stamp} RETURNING id`)).rows;
  if (!rows.length) return bad('CONFLICT', 'La sélection a changé entre-temps (autre onglet ?). Rechargez la page.', 409);
  await audit(db, ctx, action, row.id, { mode: modeOf(row), ...metadata });
  return { ok: true, status: 200, basket: await view(await load(row.id, ctx, db), db, ctx) };
}
const itemsJson = (items) => sql`${JSON.stringify(items)}::jsonb`;
const needsArray = (list) => sql`${`{${list.join(',')}}`}::text[]`;

/** the records of a basket as the sensitivity check reads them (catalogue facts only) */
async function itemFacts(items, db) {
  const found = await resolveItems(items, db);
  return items.map((i) => found.get(`${i.kind}:${i.refId}`)).filter(Boolean).map((p) => ({ categories: p.categories, title: p.title }));
}

export async function updateBasket(id, ctx, input, db = defaultDb, env = process.env) {
  const row = await load(id, ctx, db);
  if (!row) return notFound();
  const mode = modeOf(row);
  // the context is chosen at creation and never changes (a protected situation never moves to ordinary infrastructure, and back)
  if (input?.mode !== undefined && input.mode !== mode) return bad('MODE_IMMUTABLE', 'Le type d’une sélection ne change pas après sa création : créez une nouvelle sélection.', 409);
  const gate = protectedGate(row, env);
  if (!gate.ok) return gate.refusal;
  const priv = openPriv(row);
  const patch = {};
  if (input?.label !== undefined) {
    const lab = checkLabel(mode, input.label, gate.narrative);
    if (lab.ok === false) return lab;
    if (gate.narrative !== 'hds') patch.privateEncrypted = sealPriv(mode, row.id, { ...priv, label: lab.label });
  }
  if (input?.needCodes !== undefined) {
    const next = codes(input.needCodes);
    if (mode === 'INDIVIDUAL') {
      const found = sensitivityOf({ needCodes: next, items: await itemFacts(Array.isArray(row.items) ? row.items : [], db) });
      if (found.length) return sensitiveRefusal(found);
    }
    patch.needCodes = needsArray(next);
  }
  if (input?.status !== undefined) {
    if (!['ACTIVE', 'ARCHIVED'].includes(input.status)) return bad('INVALID_STATUS', 'État inconnu.');
    patch.status = input.status;
    // the 90-day anchor: set on archiving, cleared on reopening
    if (input.status !== row.status) patch.archivedAt = input.status === 'ARCHIVED' ? sql`now()` : null;
  }
  if (!Object.keys(patch).length) return { ok: true, status: 200, basket: await view(row, db, ctx) };
  return write(row, patch, ctx, db, 'SELECTION_UPDATED', { fields: Object.keys(patch).filter((k) => k !== 'archivedAt').map((k) => (k === 'privateEncrypted' ? 'label' : k)).join(',') });
}

/** « I still need this selection »: a documented confirmation of continuing need renews the 365-day anchor (owner: retention Decision 3), nothing else */
export async function confirmNeed(id, ctx, db = defaultDb, env = process.env) {
  const row = await load(id, ctx, db);
  if (!row) return notFound();
  const gate = protectedGate(row, env);
  if (!gate.ok) return gate.refusal;
  await db.execute(sql`UPDATE "ProOrientationBasket" SET "lastUsedAt" = now() WHERE id = ${row.id}`);
  await audit(db, ctx, 'SELECTION_NEED_CONFIRMED', row.id, { mode: modeOf(row) });
  return { ok: true, status: 200, basket: await view(await load(row.id, ctx, db), db, ctx) };
}

/** early deletion by its author or an administrator (owner: « support early deletion »); a linked one too (the case keeps its own record) */
export async function deleteBasket(id, ctx, db = defaultDb) {
  const row = await load(id, ctx, db);
  if (!row) return notFound();
  await db.execute(sql`DELETE FROM "ProOrientationBasket" WHERE id = ${row.id}`);
  await audit(db, ctx, 'SELECTION_DELETED', row.id, { mode: modeOf(row) });
  return { ok: true, status: 200, deleted: true };
}

export async function addItem(id, ctx, input, db = defaultDb, env = process.env) {
  const row = await load(id, ctx, db);
  if (!row) return notFound();
  const mode = modeOf(row);
  const gate = protectedGate(row, env);
  if (!gate.ok) return gate.refusal;
  if (row.status !== 'ACTIVE') return bad('ARCHIVED', 'Cette sélection est archivée : rouvrez-la d’abord.', 409);
  const kind = String(input?.kind || ''); const refId = String(input?.refId || '');
  if (!KINDS.includes(kind) || !refId) return bad('INVALID_ITEM', 'Élément inconnu.');
  const items = Array.isArray(row.items) ? row.items : [];
  if (items.some((i) => i.kind === kind && i.refId === refId)) return bad('ALREADY_IN', 'Cet élément est déjà dans la sélection.', 409);
  if (items.length >= MAX_ITEMS) return bad('TOO_MANY_ITEMS', `Une sélection compte au plus ${MAX_ITEMS} éléments.`, 409);
  const r = checkReason(mode, input, gate.narrative);
  if (r.ok === false) return r;
  // only a record the public can see right now (same D-5 rule as the public pages) can be recommended
  const found = await resolveItems([{ kind, refId }], db);
  if (!found.size) return bad('NOT_PUBLIC', 'Cette fiche n’est pas publiée ou n’est plus vérifiée : elle ne peut pas être recommandée.', 409);
  if (mode === 'INDIVIDUAL') {
    const rec = [...found.values()][0];
    const sens = sensitivityOf({ needCodes: row.needCodes || [], items: [...(await itemFacts(items, db)), { categories: rec.categories, title: rec.title }] });
    if (sens.length) return sensitiveRefusal(sens);
  }
  const key = crypto.randomUUID().slice(0, 8);
  const priv = openPriv(row);
  return write(row, { items: itemsJson([...items, { key, kind, refId, followUp: 'A_PROPOSER', addedAt: new Date().toISOString(), ...(r.reasonCode ? { reasonCode: r.reasonCode } : {}) }]),
    ...(r.reason ? { privateEncrypted: sealPriv(mode, row.id, { ...priv, reasons: { ...(priv.reasons || {}), [key]: r.reason } }) } : {}) }, ctx, db, 'SELECTION_ITEM_ADDED', { kind });
}

export async function updateItem(id, ctx, input, db = defaultDb, env = process.env) {
  const row = await load(id, ctx, db);
  if (!row) return notFound();
  const mode = modeOf(row);
  const gate = protectedGate(row, env);
  if (!gate.ok) return gate.refusal;
  const items = Array.isArray(row.items) ? row.items : [];
  const it = items.find((i) => i.key === String(input?.key || ''));
  if (!it) return bad('ITEM_NOT_FOUND', 'Élément introuvable dans la sélection.', 404);
  const patch = {};
  let next = items;
  if (input?.followUp !== undefined) {
    if (!FOLLOW_UPS[input.followUp]) return bad('INVALID_FOLLOW_UP', 'Suivi inconnu.');
    next = next.map((i) => (i.key === it.key ? { ...i, followUp: input.followUp } : i));
  }
  if (input?.reasonCode !== undefined) {
    const code = input.reasonCode ? String(input.reasonCode) : null;
    if (code && !REASON_CODES[code]) return bad('INVALID_REASON', 'Motif inconnu.');
    next = next.map((i) => { if (i.key !== it.key) return i; const rest = { ...i }; delete rest.reasonCode; return code ? { ...rest, reasonCode: code } : rest; });
  }
  if (next !== items) patch.items = itemsJson(next);
  if (input?.reason !== undefined) {
    const r = checkReason(mode, { reason: input.reason }, gate.narrative);
    if (r.ok === false) return r;
    const priv = openPriv(row);
    patch.privateEncrypted = sealPriv(mode, row.id, { ...priv, reasons: { ...(priv.reasons || {}), [it.key]: r.reason } });
  }
  return Object.keys(patch).length ? write(row, patch, ctx, db, 'SELECTION_ITEM_UPDATED') : { ok: true, status: 200, basket: await view(row, db, ctx) };
}

export async function removeItem(id, ctx, key, db = defaultDb, env = process.env) {
  const row = await load(id, ctx, db);
  if (!row) return notFound();
  const gate = protectedGate(row, env);
  if (!gate.ok) return gate.refusal;
  const items = Array.isArray(row.items) ? row.items : [];
  if (!items.some((i) => i.key === key)) return bad('ITEM_NOT_FOUND', 'Élément introuvable dans la sélection.', 404);
  const priv = openPriv(row); const reasons = { ...(priv.reasons || {}) }; delete reasons[key];
  const patch = { items: itemsJson(items.filter((i) => i.key !== key)) };
  if (gate.narrative !== 'hds' && priv.reasons?.[key] !== undefined) patch.privateEncrypted = sealPriv(modeOf(row), row.id, { ...priv, reasons });
  return write(row, patch, ctx, db, 'SELECTION_ITEM_REMOVED');
}

/**
 * Link the basket to a case the caller may open RIGHT NOW: the case-record predicate of pro-cases openCase (caseRecordAccessSql: grant not revoked, referral
 * grant not lapsed, RGPD art. 18 restriction, membership, assignment rule) — R42, F7. Only a PROTECTED selection can be linked (owner Decision 2 C).
 */
export async function linkCase(id, ctx, caseId, db = defaultDb, env = process.env) {
  const row = await load(id, ctx, db);
  if (!row) return notFound();
  const mode = modeOf(row);
  if (!caseId) return write(row, { caseId: null }, ctx, db, 'SELECTION_CASE_UNLINKED');
  if (mode === 'RESOURCE') return bad('RESOURCE_NO_CASE', 'Une collection de ressources ne concerne aucune personne : elle ne peut pas être reliée à un dossier.', 409);
  if (mode !== 'PROTECTED') return bad('LINK_REQUIRES_PROTECTED', 'Seule une sélection protégée peut être reliée à un dossier suivi : créez une sélection protégée.', 409);
  const gate = protectedPath(env);
  if (!gate.ok) return gate.refusal;
  const [ok] = (await db.execute(sql`SELECT 1 AS ok FROM "ProCase" c WHERE c.id = ${String(caseId)} AND c."structureId" = ${ctx.structureId}
    AND ${caseRecordAccessSql(sql`c."sharedDiagnosticId"`, ctx)}`)).rows;
  if (!ok) return bad('CASE_NOT_AVAILABLE', 'Ce dossier n’est pas ouvert pour vous (partage retiré, ou dossier attribué à quelqu’un d’autre).', 404);
  return write(row, { caseId: String(caseId) }, ctx, db, 'SELECTION_CASE_LINKED');
}

/** why, as the PERSON reads it: the need it answers, from the catalogue only (the professional's working label and reasons stay with the professional) */
export function personWhy(item, needCodes) {
  const matched = (item.needs || []).filter((n) => needCodes.includes(n));
  return matched.length ? `En lien avec votre besoin ${matched.map((n) => `« ${needLabel(n)} »`).join(' et ')}.` : 'Proposé par la personne qui vous accompagne.';
}

/** The text the person receives (and the printout): public items only, each with why, official source and verification date, and the orientation-not-decision notice. */
export function summaryText(basket, { structureName = '', origin = '' } = {}) {
  const day = (d) => (d ? new Date(d).toLocaleDateString('fr-FR', { timeZone: 'Europe/Paris' }) : 'date inconnue');
  const shown = basket.items.filter((i) => i.stillPublic && i.followUp !== 'SANS_SUITE');
  const lines = [`Pistes d’orientation préparées pour vous${structureName ? ` par ${structureName}` : ''} le ${day(new Date())}.`];
  if (basket.needs.length) lines.push(`Besoins pris en compte : ${basket.needs.map((n) => n.label).join(', ')}.`);
  lines.push('Ces pistes sont une orientation, pas une décision : seul l’organisme concerné décide de vos droits, après examen de votre situation.', '');
  shown.forEach((i, n) => {
    lines.push(`${n + 1}. ${i.title} (${i.kindLabel}${i.place ? `, ${i.place}` : ''})`, `   Pourquoi : ${personWhy(i, basket.needCodes || [])}`);
    if (i.sourceUrl) lines.push(`   Source officielle : ${i.sourceUrl} (vérifiée le ${day(i.verifiedAt)})`);
    lines.push(`   Fiche : ${origin}${i.path}`);
  });
  if (!shown.length) lines.push('Aucune piste à transmettre pour le moment.');
  return lines.join('\n');
}

/**
 * Post the summary as a CITIZEN-visible note on the linked case (pro-cases.addNote re-checks the grant and the access rule; closed case = refused).
 * R12 P8-SEL: a PROTECTED basket only; HDS narrative mode = refused cleanly (the note body would have to go to the HDS service, which this path does not do:
 * SHARE_AT_HDS); no duplicate: a basket already transmitted and unchanged since (updatedAt not after sharedAt) is refused (ALREADY_SHARED), and the
 * transmission is CLAIMED by a compare-and-set before the note is written (two concurrent clicks: one note), released if the note is refused.
 */
export async function shareToCase(id, ctx, { structureName = '', origin = '' } = {}, db = defaultDb, env = process.env) {
  const row = await load(id, ctx, db);
  if (!row) return notFound();
  if (modeOf(row) !== 'PROTECTED' || !row.caseId) return bad('NO_CASE', 'Reliez d’abord la sélection protégée à un dossier suivi : la personne la verra dans son espace, au titre du partage qu’elle vous a accordé.', 409);
  const gate = protectedPath(env);
  if (!gate.ok) return gate.refusal;
  if (gate.narrative === 'hds') return bad(SHARE_AT_HDS, SHARE_AT_HDS_MESSAGE, 422);
  if (row.sharedAt && row.updatedAt && new Date(row.updatedAt).getTime() <= new Date(row.sharedAt).getTime()) {
    return bad(ALREADY_SHARED, 'Ce récapitulatif a déjà été transmis et la sélection n’a pas changé depuis : rien n’a été envoyé une seconde fois.', 409);
  }
  const basket = await view(row, db, ctx);
  if (!basket.items.some((i) => i.stillPublic && i.followUp !== 'SANS_SUITE')) return bad('EMPTY', 'Aucune piste publiée à transmettre.', 409);
  const claimed = (await db.execute(sql`UPDATE "ProOrientationBasket" SET "sharedAt" = now(), "updatedAt" = now(), "lastUsedAt" = now()
    WHERE id = ${row.id} AND "updatedAt"::text = ${row.stamp} RETURNING "sharedAt"::text AS at`)).rows;
  if (!claimed.length) return bad(ALREADY_SHARED, 'La sélection vient d’être transmise ou modifiée (autre onglet ?). Rechargez la page.', 409);
  const release = () => db.execute(sql`UPDATE "ProOrientationBasket" SET "sharedAt" = ${row.sharedAt ?? null} WHERE id = ${row.id} AND "sharedAt"::text = ${claimed[0].at}`);
  let out;
  try { out = await addNote(row.caseId, { visibility: 'CITIZEN', body: summaryText(basket, { structureName, origin }).slice(0, 4000) }, ctx, db, env); }
  catch (e) { await release(); throw e; }
  if (out.ok === false) {
    await release();
    return out.code === NARRATIVE_AT_HDS ? bad(SHARE_AT_HDS, SHARE_AT_HDS_MESSAGE, 422) : out;
  }
  // the follow-up marks move with the transmission; updatedAt stays equal to sharedAt (« unchanged since »)
  await db.execute(sql`UPDATE "ProOrientationBasket" SET items = ${itemsJson(row.items.map((i) => (i.followUp === 'A_PROPOSER' ? { ...i, followUp: 'PROPOSE' } : i)))}, "updatedAt" = "sharedAt" WHERE id = ${row.id}`);
  await audit(db, ctx, 'SELECTION_SHARED', row.id, { mode: 'PROTECTED' });
  return { ok: true, status: 200, shared: true, noteId: out.note.id, basket: await view(await load(row.id, ctx, db), db, ctx) };
}

// access withdrawal, departure, closure: api/_services/orientation-basket-lifecycle.js (no import of the case services: the withdrawal paths call it)
export { endSelectionsForClosedOrganization, endSelectionsForDeparture, shredUnreachableLinkedBaskets } from './orientation-basket-lifecycle.js';

// ── discreet expiry reminder (owner Decision 3: « notify the professional through a discreet in-app reminder before expiry ») ───────────────────────

export const EXPIRY_NOTICE_DAYS = 30;
/**
 * Once per basket and per retention cycle (a later substantive use starts a new cycle): the AUTHOR of an unlinked basket whose last substantive use is
 * older than ORIENTATION_BASKET_ACTIVE_DAYS - 30 days receives one in-app notice (selection_expiring: no label, no need, no record — the basket id only).
 * @param {any} db @param {{ now?: Date, send?: Function, policy?: any, limit?: number }} [opts]
 */
export async function sendExpiryReminders(db = defaultDb, { now = new Date(), send, policy = RETENTION_POLICY, limit = 500 } = {}) {
  const days = policyDays(policy, 'ORIENTATION_BASKET_ACTIVE_DAYS');
  const from = new Date(now.getTime() - (days - EXPIRY_NOTICE_DAYS) * 864e5);
  const rows = (await db.execute(sql`SELECT b.id, b."structureId", b."ownerProUserId" FROM "ProOrientationBasket" b JOIN "ProUser" u ON u.id = b."ownerProUserId" AND u.status = 'active'
    WHERE b.status = 'ACTIVE' AND b."caseId" IS NULL AND b."lastUsedAt" IS NOT NULL AND b."lastUsedAt" < ${from}
    AND NOT EXISTS (SELECT 1 FROM "ProNotification" n WHERE n."userId" = b."ownerProUserId" AND n.type = 'selection_expiring' AND n.metadata->>'basketId' = b.id AND n."createdAt" >= b."lastUsedAt")
    LIMIT ${limit}`)).rows;
  let sent = 0;
  for (const r of rows) {
    try {
      const fn = send || (await import('./pro-notifications.js')).notify;
      await fn({ structureId: r.structureId, to: [r.ownerProUserId], type: 'selection_expiring', title: 'Une sélection arrive à expiration',
        message: `Une de vos sélections n’a pas été utilisée depuis longtemps : elle sera supprimée dans ${EXPIRY_NOTICE_DAYS} jours environ, sauf si vous confirmez qu’elle reste utile.`,
        metadata: { basketId: r.id } });
      sent += 1;
    } catch { /* counted as not sent */ }
  }
  return { due: rows.length, sent };
}

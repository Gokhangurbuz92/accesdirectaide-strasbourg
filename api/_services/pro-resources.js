// @ts-nocheck
/**
 * R11-X — directive 03 §7.8 (professional resource centre) and §7.9 (professional directory). Read only: nothing is stored, no table, no migration,
 * nothing generated. Capability pro.resource_centre (closed in Production; route gate in api/_utils/capabilities.js).
 *
 * §7.8 — every item comes from an EXISTING, already-verified reference file of the repository (bundled: data/**):
 *   LEGISLATION  data/rules/legal-articles.index.v1.json — the DILA LEGI open data (Légifrance) articles cited by the research register: code, articles,
 *                « en vigueur depuis » (dateDebut) as the version, the LEGI snapshot date (referenceDate) as the verification date, the Légifrance URL.
 *                An unresolved reference is listed WITHOUT a link and marked « non rattachée ». Never a legal reading: no rule is derived.
 *   GUIDANCE     data/reference/rights-public-view.v1.json aidFiches — the official Service-Public fiches the public rights view cites, with the date
 *                ADA read them (readAt = verification date), their own modification date (version) and their official URL. A fiche absent or
 *                redirected at the last read is not listed as current: it is marked « à revérifier ».
 *   TEMPLATES    data/reference/trames/index.v1.json — the code-versioned trames: APPROVED ones (key, version, review date, ADA editorial provenance —
 *                « trame de travail ADA, ni formulaire officiel »); a trame in any other review state (the sector draft DRAFT_AWAITING_EXPERT) is listed
 *                as NOT usable and never as verified guidance.
 * An item without a verification date says so (`verifiedAt: null` → « date de vérification inconnue »); `verified` is true only with a source URL or an
 * approved ADA editorial review AND a date. Generated content (anything whose provenance is a model) is never listed as verified: `isGenerated` drops it.
 *
 * §7.9 — the directory of verified services and ORGANISATIONAL contacts: structures that pass the public visibility rule in STRICT mode
 * (api/lib/publicVisibility.js visibleSql — verified, current, source established, no hold), with their public name, type, address, phone, website,
 * opening hours, services and audiences. NEVER a member of staff: no ProUser name, e-mail, identifier, agenda or schedule (the organisation e-mail is
 * dropped when it is the login of one of its members). Collaboration goes through the existing referral paths (links only: choosing a service sends
 * nothing).
 */
import fs from 'node:fs';
import path from 'node:path';
import { sql } from 'drizzle-orm';
import { db as defaultDb } from '../../src/db/index.js';
import { visibleSql } from '../lib/publicVisibility.js';
import logger from '../_utils/logger.js';
import { registry } from './trames.js';

export const RESOURCE_KINDS = Object.freeze(['LEGISLATION', 'GUIDANCE', 'TEMPLATE']);
export const PAGE_SIZE = 25;
export const DIRECTORY_PAGE_SIZE = 20;
/** the existing referral paths a professional may use to collaborate (links only) */
export const COLLABORATION_PATHS = Object.freeze([
  { id: 'referral', to: '/pro/orientations', module: 'referrals' },
  { id: 'social_referral', to: '/pro/orientations-sociales', module: 'socialReferrals' },
  { id: 'selection', to: '/pro/selections', module: 'selections' },
]);
const OFFICIAL_HOSTS = /^https:\/\/(www\.)?(legifrance\.gouv\.fr|service-public\.(gouv\.)?fr)\//;
const DATE = /^\d{4}-\d{2}-\d{2}/;
const STRICT = Object.freeze({ mode: /** @type {'strict'} */ ('strict') });

const unavailable = (what) => ({ ok: false, status: 503, code: 'SERVICE_UNAVAILABLE', message: `${what} n’est pas disponible pour le moment : rien n’est affiché plutôt qu’une liste incomplète.` });

/** plain query text: control characters removed, bounded; never reflected as markup @param {unknown} v @param {number} [max] */
export function cleanQuery(v, max = 80) {
  return [...String(v ?? '').normalize('NFC')].filter((c) => c.charCodeAt(0) >= 32 && c.charCodeAt(0) !== 127 && c !== '<' && c !== '>').join('').trim().slice(0, max);
}
const fold = (s) => String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
const dateOnly = (v) => (typeof v === 'string' && DATE.test(v) ? v.slice(0, 10) : null);

/** provenance written by a language model (never presented as verified) @param {any} item */
export function isGenerated(item) {
  const k = fold(item?.provenance?.kind || ''); const p = fold(item?.provenance?.publisher || '');
  return /\b(ai|ia|llm|model|generat)/.test(k) || /\b(ai|ia|llm|model)\b/.test(p);
}

/** verified = a date AND (an official URL, or an ADA editorial approval) @param {any} item */
export function isVerifiedItem(item) {
  if (!item || isGenerated(item) || !item.verifiedAt || item.usable === false) return false;
  return Boolean((item.url && OFFICIAL_HOSTS.test(item.url)) || (item.provenance?.kind === 'ADA_EDITORIAL' && item.reviewState === 'APPROVED'));
}

const root = () => process.cwd();
const readJson = (rel) => JSON.parse(fs.readFileSync(path.join(root(), rel), 'utf8'));

/** legislation from the LEGI index (pure on its input) @param {any} index */
export function legislationItems(index) {
  const snapshot = dateOnly(index?.referenceDate);
  const publisher = index?.source?.attribution || 'DILA — Légifrance';
  return (index?.references || []).map((r, i) => {
    const arts = (r.articles || []).filter((a) => typeof a.url === 'string' && OFFICIAL_HOSTS.test(a.url));
    const versions = arts.map((a) => dateOnly(a.dateDebut)).filter(Boolean).sort();
    return {
      id: `legi:${i}:${String(r.basis || '').replace(/[^A-Za-z0-9-]/g, '').slice(0, 40)}`,
      kind: 'LEGISLATION',
      title: String(r.basis || ''),
      subtitle: String(r.code || ''),
      url: arts[0]?.url || null,
      articles: arts.map((a) => ({ num: String(a.num || ''), url: a.url, inForceSince: dateOnly(a.dateDebut) })).slice(0, 40),
      version: versions.length ? versions[versions.length - 1] : null,
      verifiedAt: arts.length ? snapshot : null,
      resolved: arts.length > 0 && !r.unresolved,
      provenance: { kind: 'OFFICIAL_OPEN_DATA', publisher, licence: index?.source?.licence || null, dataset: index?.source?.dataset || null },
    };
  });
}

/** official guidance from the public rights view (pure) @param {any} view */
export function guidanceItems(view) {
  return (view?.aidFiches || []).filter((f) => typeof f.url === 'string' && OFFICIAL_HOSTS.test(f.url)).map((f) => {
    const current = f.present === true && !f.redirectedTo;
    return {
      id: `fiche:${String(f.id || '').replace(/[^A-Za-z0-9]/g, '')}`,
      kind: 'GUIDANCE',
      title: String(f.title || f.id || ''),
      subtitle: String(f.id || ''),
      url: f.url,
      version: dateOnly(f.modifiedAt),
      verifiedAt: current ? dateOnly(f.readAt) : null,
      recheck: !current,
      provenance: { kind: 'OFFICIAL_PUBLICATION', publisher: 'Service-Public.fr (DILA)', licence: 'Licence Ouverte / Open Licence 2.0' },
    };
  });
}

/** trames (pure): approved ones usable, the others listed as not usable @param {any} index @param {(file: string) => any} readTrame @param {string} lang */
export function templateItems(index, readTrame, lang = 'fr') {
  return (index?.trames || []).map((e) => {
    let t = null;
    try { t = readTrame(e.file); } catch { t = null; }
    const approved = e.reviewState === 'APPROVED' && t?.reviewState === 'APPROVED';
    const label = t?.label?.[lang] || t?.label?.fr || e.key;
    return {
      id: `trame:${e.key}`,
      kind: 'TEMPLATE',
      title: String(label),
      subtitle: String(t?.documentType || ''),
      url: null,
      link: approved ? '/pro/dossiers/trames' : null,
      version: String(e.version || ''),
      verifiedAt: approved ? dateOnly(t?.reviewedAt) : null,
      reviewState: String(e.reviewState || ''),
      usable: approved,
      provenance: { kind: String(t?.source?.kind || 'UNKNOWN'), publisher: approved ? 'ADA (relecture éditoriale)' : 'ADA (projet non validé)', note: t?.source?.note || null },
    };
  });
}

/** the trame index and files as the trames module validated them */
function registryTrames() {
  const r = registry();
  const byFile = new Map((r.index?.trames || []).map((/** @type {any} */ e) => [e.file, r.trames.get(`${e.key}@${e.version}`) || null]));
  return { index: r.index, file: (/** @type {string} */ f) => byFile.get(f) || null };
}

/** every resource item, labelled (generated ones dropped) @param {{ lang?: string, read?: (rel: string) => any }} [o] */
export function allResources(o = {}) {
  const read = o.read || readJson;
  // R11-H (AUD-226): the trames come through their one module (api/_services/trames.js registry: validated, cached); a test may inject the files
  const trameSource = o.read ? { index: read('data/reference/trames/index.v1.json'), file: (/** @type {string} */ f) => read(`data/reference/trames/${f}`) } : registryTrames();
  const items = [
    ...legislationItems(read('data/rules/legal-articles.index.v1.json')),
    ...guidanceItems(read('data/reference/rights-public-view.v1.json')),
    ...templateItems(trameSource.index, trameSource.file, o.lang),
  ];
  return items.filter((it) => !isGenerated(it)).map((it) => ({ ...it, verified: isVerifiedItem(it) }));
}

/** GET ?view=resources @param {{ kind?: string, q?: string, page?: any, lang?: string }} q @param {{ read?: (rel: string) => any }} [deps] */
export function listResources(q = {}, deps = {}) {
  let items;
  try { items = allResources({ lang: q.lang, read: deps.read }); } catch (e) {
    logger.error({ err: { name: e?.name, code: e?.code } }, '[pro/resources] reference files unreadable');
    return unavailable('Le centre de ressources');
  }
  const kind = RESOURCE_KINDS.includes(String(q.kind || '')) ? String(q.kind) : null;
  const text = fold(cleanQuery(q.q));
  const filtered = items.filter((it) => (!kind || it.kind === kind) && (!text || fold(`${it.title} ${it.subtitle}`).includes(text)));
  const page = Math.max(1, Math.min(100, Number(q.page) || 1));
  const counts = Object.fromEntries(RESOURCE_KINDS.map((k) => [k, items.filter((it) => it.kind === k).length]));
  return { ok: true, status: 200, items: filtered.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE), total: filtered.length, page, pageSize: PAGE_SIZE,
    counts, kinds: RESOURCE_KINDS };
}

/** GET ?view=directory @param {{ q?: string, domain?: string, commune?: string, page?: any }} q @param {{ db?: any }} [deps] */
export async function listDirectory(q = {}, deps = {}) {
  const db = deps.db || defaultDb;
  const text = cleanQuery(q.q, 80); const commune = cleanQuery(q.commune, 60);
  // nosemgrep: regex_dos -- constant linear-time regex (no nested unbounded quantifier) on bounded or trusted input
  const domain = /^[a-z0-9_-]{1,48}$/.test(String(q.domain || '')) ? String(q.domain) : '';
  const page = Math.max(1, Math.min(200, Number(q.page) || 1));
  const where = [visibleSql('structure', { ...STRICT, alias: 's' })];
  if (text.length >= 2) where.push(sql`(s.nom ILIKE ${`%${text}%`} OR s.description_courte ILIKE ${`%${text}%`})`);
  if (commune) where.push(/^\d{5}$/.test(commune) ? sql`s.code_postal = ${commune}` : sql`s.ville ILIKE ${`%${commune}%`}`);
  if (domain) where.push(sql`(${domain} = ANY(COALESCE(s.categories_aidees, ARRAY[]::text[])) OR ${domain} = ANY(COALESCE(s.services, ARRAY[]::text[])))`);
  const whereSql = sql.join(where, sql` AND `);
  try {
    const rows = (await db.execute(sql`SELECT s.id, s.slug, s.nom, s.type_structure, s.description_courte, s.adresse, s.code_postal, s.ville, s.telephone,
        CASE WHEN EXISTS (SELECT 1 FROM "ProUser" u WHERE lower(u.email) = lower(btrim(COALESCE(s.email, '')))) THEN NULL ELSE s.email END AS email,
        s.site_web, s.horaires, s.services, s.publics_accueillis, s.categories_aidees, s.accessibilite_pmr, s.date_verification,
        COALESCE(s.source_url_exact, s.source_url) AS source_url, count(*) OVER()::int AS total
      FROM "Structure" s WHERE ${whereSql}
      ORDER BY s.nom ASC, s.id ASC LIMIT ${DIRECTORY_PAGE_SIZE} OFFSET ${(page - 1) * DIRECTORY_PAGE_SIZE}`)).rows || [];
    const total = rows[0]?.total || 0;
    return { ok: true, status: 200, page, pageSize: DIRECTORY_PAGE_SIZE, total, collaboration: COLLABORATION_PATHS,
      services: rows.map((r) => ({ id: r.id, slug: r.slug, name: r.nom, type: r.type_structure, summary: r.description_courte || null,
        address: [r.adresse, [r.code_postal, r.ville].filter(Boolean).join(' ')].filter(Boolean).join(', ') || null,
        phone: r.telephone || null, email: r.email || null, website: /^https?:\/\//i.test(String(r.site_web || '')) ? r.site_web : null, openingHours: r.horaires || null,
        services: Array.isArray(r.services) ? r.services.slice(0, 20) : [], audiences: Array.isArray(r.publics_accueillis) ? r.publics_accueillis.slice(0, 20) : [],
        domains: Array.isArray(r.categories_aidees) ? r.categories_aidees.slice(0, 20) : [], stepFreeAccess: r.accessibilite_pmr === true,
        verifiedAt: r.date_verification ? new Date(r.date_verification).toISOString().slice(0, 10) : null, sourceUrl: r.source_url || null })) };
  } catch (e) {
    logger.error({ err: { name: e?.name, code: e?.code } }, '[pro/resources] directory read failed');
    return unavailable('L’annuaire');
  }
}

/**
 * R11-P (owner programme 01/12/2026: addendum 02 §1 and §5, directive 03 §9–11 and §14) — the organisation side of the adaptive ADA Pro workspace:
 * the unit hierarchy under a Structure (OrgUnit), memberships with validity (OrgUnitMember: permanent, temporary, replacement), the occupational
 * functions and responsibilities actually exercised (ProUserFunction), the guided organisation templates (data/reference/pro-org-templates.v1.json),
 * the readiness checks and the departure / revocation of the internal organisation. Tables of migration 0066; no schema change.
 *
 * Separation (addendum 02 §1): a FUNCTION (what a member does) ≠ a RESPONSIBILITY (a task area) ≠ a PERMISSION (role, schedule delegation, unit
 * COORDINATOR / MANAGER — granted only by an explicit administrator action, journaled) ≠ SERVICE ELIGIBILITY (the booking configuration's service
 * scope, rdv-booking-config.js) ≠ AVAILABILITY (hours, absences, calendar). A function or a template never grants an access; the allocation engine
 * reads only CONFIRMED functions (api/_services/rdv-allocation.js evaluateTeamV2), which the readiness checks reuse.
 *
 * Tenant: every statement is bound to the caller's structure; another structure's unit, member or membership answers 404 (no existence oracle), and the
 * composite foreign keys of 0066 refuse a cross-structure row anyway. Writes: the structure's administrator only. Reads: administrator or a unit
 * MANAGER (no e-mail address for a manager). No case file moves here: a replacement covers availability and allocation, never a dossier.
 */
import crypto from 'node:crypto';
import { sql } from 'drizzle-orm';
import { db as defaultDb } from '../../src/db/index.js';
import { AUTH_ROLE, logProAudit } from '../_utils/auth.js';
import { caseworkSchemaInstalled } from '../_utils/schema-features.js';
import { readBookingConfig, unconfirmedServiceScopes, writeBookingConfig, allocationV2 } from './rdv-booking-config.js';
import { evaluateTeamV2, isAllocationManager } from './rdv-allocation.js';
import { libraryFunction, libraryResponsibility, occupationLibrary, orgTemplate, orgTemplates } from '../lib/pro-workspace-library.js';
import { measureSetupComplexity, planTemplate } from '../../src/lib/proOrgTemplatePlan.js';

/** @typedef {{ userId: string, structureId: string, role: string }} ProCtx */
/** @typedef {any} Runner */
/** @typedef {{ status: number, body: any }} Out */

/** @type {(r: any) => any[]} */
const rowsOf = (r) => (Array.isArray(r?.rows) ? r.rows : Array.isArray(r) ? r : []);
/** @param {string} code @param {number} [status] @param {Record<string, any>} [extra] @returns {Out} */
const fail = (code, status = 400, extra = {}) => ({ status, body: { error: code, code, ...extra } });

export const UNIT_KINDS = Object.freeze(['ESTABLISHMENT', 'SITE', 'SERVICE', 'TEAM']);
export const UNIT_ROLES = Object.freeze(['MEMBER', 'COORDINATOR', 'MANAGER']);
export const ASSIGNMENT_KINDS = Object.freeze(['PERMANENT', 'TEMPORARY', 'REPLACEMENT']);
/** controlled exceptions (addendum 02 §1): a function outside the structure's template, or more than MAX_FUNCTIONS, needs one of these codes (journaled) */
export const EXCEPTION_CODES = Object.freeze(['MULTIDISCIPLINARY_ROLE', 'REPLACEMENT_COVER', 'SMALL_STRUCTURE', 'TRAINING_OR_TRANSITION', 'OTHER_DOCUMENTED']);
export const MAX_FUNCTIONS = 4;
const MAX_WINDOW_MS = 2 * 366 * 86_400_000;
const ID = /^[A-Za-z0-9_-]{1,80}$/;

/* --------------------------------------------------------------------------------------------------------------------------------- who may do what */

/** @param {ProCtx} proCtx */
export const isStructureAdmin = (proCtx) => proCtx.role === AUTH_ROLE.STRUCTURE_ADMIN || proCtx.role === AUTH_ROLE.SUPERADMIN;

/**
 * May this member read the organisation (tree, memberships, functions, absences, readiness): the administrator or a unit MANAGER now.
 * @param {ProCtx} proCtx @param {Runner} [database]
 */
export async function canReadOrganisation(proCtx, database = defaultDb) {
  return isStructureAdmin(proCtx) || isAllocationManager(proCtx, database);
}

/**
 * R11-H (AUD-123 / AUD-225): what a unit MANAGER may see of the staff — the units they manage now and their sub-units, and the members who belong (or
 * belonged within the 90-day history window) to those units, themselves included. `null` = structure-wide: the administrator only.
 * @param {ProCtx} proCtx @param {Runner} [database] @param {{ now?: Date }} [opts]
 * @returns {Promise<{ unitIds: Set<string>, memberIds: Set<string> } | null>}
 */
export async function managerScope(proCtx, database = defaultDb, { now = new Date() } = {}) {
  if (['STRUCTURE_ADMIN', 'SUPERADMIN'].includes(String(proCtx.role || '').toUpperCase())) return null;
  const sid = proCtx.structureId;
  const units = rowsOf(await database.execute(sql`SELECT id, "parentId" FROM "OrgUnit" WHERE "structureId" = ${sid}`));
  const managed = rowsOf(await database.execute(sql`SELECT "orgUnitId" AS id FROM "OrgUnitMember" WHERE "structureId" = ${sid} AND "proUserId" = ${proCtx.userId}
    AND "roleInUnit" = 'MANAGER' AND "validFrom" <= ${now} AND ("validTo" IS NULL OR "validTo" > ${now})`));
  const unitIds = new Set(managed.map((/** @type {any} */ r) => String(r.id)));
  for (let grew = true; grew;) {
    grew = false;
    for (const u of units) if (u.parentId && unitIds.has(String(u.parentId)) && !unitIds.has(String(u.id))) { unitIds.add(String(u.id)); grew = true; }
  }
  const ids = [...unitIds];
  const members = ids.length ? rowsOf(await database.execute(sql`SELECT DISTINCT "proUserId" AS id FROM "OrgUnitMember" WHERE "structureId" = ${sid}
    AND "orgUnitId" IN (${sql.join(ids.map((x) => sql`${x}`), sql`, `)}) AND ("validTo" IS NULL OR "validTo" > ${new Date(now.getTime() - 90 * 86_400_000)})`)) : [];
  return { unitIds, memberIds: new Set([String(proCtx.userId), ...members.map((/** @type {any} */ r) => String(r.id))]) };
}

/**
 * Verified authorities of a structure (addendum 02 §1 « MJPM only with verified authority flags », directive 03 §11):
 *   MJPM_VERIFIED — the structure is a VERIFIED FINESS category 340 « Service mandataire judiciaire à la protection des majeurs » (official registry,
 *   verification chain), or an administrator VERIFIED at least one legal-protection mandate of kind MJPM linked to it (G14-R3G). Never a declaration.
 * @param {string} structureId @param {Runner} [database] @returns {Promise<string[]>}
 */
export async function structureAuthorities(structureId, database = defaultDb) {
  const [s] = rowsOf(await database.execute(sql`SELECT verification_status AS v, type_finess AS t, numero_finess AS f FROM "Structure" WHERE id = ${structureId}`));
  if (s && s.v === 'VERIFIED' && String(s.t || '') === '340' && s.f) return ['MJPM_VERIFIED'];
  const [has] = rowsOf(await database.execute(sql`SELECT to_regclass('"LegalProtectionMandate"') IS NOT NULL AS ok`));
  if (has?.ok === true) {
    const [m] = rowsOf(await database.execute(sql`SELECT 1 AS ok FROM "LegalProtectionMandate" WHERE "structureId" = ${structureId} AND "representativeKind" = 'MJPM' AND status = 'VERIFIED' LIMIT 1`));
    if (m) return ['MJPM_VERIFIED'];
  }
  return [];
}

/* -------------------------------------------------------------------------------------------------------------------------------------- reads */

/** the structure's settings keys this module uses (organisation template choice, taxonomy of template services) @param {string} structureId @param {Runner} database */
async function orgSettings(structureId, database) {
  const [r] = rowsOf(await database.execute(sql`SELECT settings_json -> 'orgTemplate' AS t, settings_json -> 'serviceTaxonomy' AS x FROM "Structure" WHERE id = ${structureId}`));
  const t = r?.t && typeof r.t === 'object' && typeof r.t.key === 'string' ? { key: String(r.t.key), version: String(r.t.version || ''), appliedAt: r.t.appliedAt || null } : null;
  return { orgTemplate: t, serviceTaxonomy: r?.x && typeof r.x === 'object' ? r.x : {} };
}

/** active members of the structure that the organisation configures @param {string} structureId @param {Runner} database */
async function activeMembers(structureId, database) {
  return rowsOf(await database.execute(sql`SELECT u.id, u.email, upper(u.role) AS role, u.mfa_enabled AS mfa, u."canManageSchedule" AS "scheduleManager", p."displayName" AS "displayName"
    FROM "ProUser" u LEFT JOIN "ProProfile" p ON p."proUserId" = u.id
    WHERE u."structureId" = ${structureId} AND u.status = 'active' AND upper(u.role) IN ('PRO', 'STRUCTURE_ADMIN') ORDER BY u."createdAt", u.id`));
}

/** a member label: the administrator sees the e-mail address (as on the team screen); a unit manager sees the display name or a neutral handle */
function memberLabel(/** @type {any} */ m, /** @type {boolean} */ admin) {
  const name = typeof m.displayName === 'string' && m.displayName.trim() ? m.displayName.trim().slice(0, 80) : null;
  if (admin) return name ? `${name} (${m.email})` : String(m.email);
  return name || `Membre ${String(m.id).slice(-4)}`;
}

/**
 * The organisation as the administrator (or a unit manager) sees it.
 * @param {ProCtx} proCtx @param {{ now?: Date }} [opts] @param {Runner} [database] @returns {Promise<Out>}
 */
export async function organisationView(proCtx, { now = new Date() } = {}, database = defaultDb) {
  if (!(await caseworkSchemaInstalled(database))) return { status: 200, body: { available: false } };
  if (!(await canReadOrganisation(proCtx, database))) return fail('ORGANISATION_MANAGERS_ONLY', 403);
  const sid = proCtx.structureId;
  const admin = isStructureAdmin(proCtx);
  const units = rowsOf(await database.execute(sql`SELECT id, "parentId", kind, name, siret, "finessEt", "isActive" FROM "OrgUnit" WHERE "structureId" = ${sid} ORDER BY "createdAt", id`));
  const memberships = rowsOf(await database.execute(sql`SELECT id, "orgUnitId", "proUserId", "roleInUnit", "assignmentKind", "replacesProUserId", "validFrom", "validTo"
    FROM "OrgUnitMember" WHERE "structureId" = ${sid} AND ("validTo" IS NULL OR "validTo" > ${new Date(now.getTime() - 90 * 86_400_000)}) ORDER BY "validFrom", id`));
  const functions = rowsOf(await database.execute(sql`SELECT id, "proUserId", "functionCode", "libraryVersion", "isPrimary", "confirmedAt", "validFrom", "validTo"
    FROM "ProUserFunction" WHERE "structureId" = ${sid} AND ("validTo" IS NULL OR "validTo" > ${now}) ORDER BY "isPrimary" DESC, "createdAt", id`));
  const members = (await activeMembers(sid, database)).map((m) => ({ id: m.id, label: memberLabel(m, admin), role: m.role, mfa: m.mfa === true }));
  const settings = await orgSettings(sid, database);
  const authorities = await structureAuthorities(sid, database);
  const at = now.getTime();
  // R11-H (AUD-123): a unit manager reads the units they manage and their members only; the administrator reads the whole structure
  const scope = await managerScope(proCtx, database, { now });
  const inUnit = (/** @type {any} */ x) => !scope || scope.unitIds.has(String(x));
  const inMembers = (/** @type {any} */ x) => !scope || scope.memberIds.has(String(x));
  return { status: 200, body: {
    available: true,
    canEdit: admin,
    scope: scope ? 'UNITS' : 'STRUCTURE',
    libraryVersion: occupationLibrary().version,
    templatesVersion: orgTemplates().version,
    orgTemplate: settings.orgTemplate,
    authorities,
    units: units.filter((u) => inUnit(u.id)),
    members: members.filter((m) => inMembers(m.id)),
    memberships: memberships.filter((x) => inUnit(x.orgUnitId)).map((x) => ({ ...x, current: new Date(x.validFrom).getTime() <= at && (!x.validTo || new Date(x.validTo).getTime() > at) })),
    functions: functions.filter((f) => inMembers(f.proUserId)).map((f) => ({ id: f.id, proUserId: f.proUserId, code: f.functionCode, kind: String(f.functionCode).startsWith('resp.') ? 'RESPONSIBILITY' : 'FUNCTION',
      libraryVersion: f.libraryVersion, isPrimary: f.isPrimary === true, confirmed: Boolean(f.confirmedAt), validFrom: f.validFrom, validTo: f.validTo,
      known: Boolean(libraryFunction(f.functionCode) || libraryResponsibility(f.functionCode)) })),
  } };
}

/**
 * The library and the templates as the onboarding shows them (French source labels; the console translates by code).
 * @returns {Out}
 */
export function libraryView() {
  const lib = occupationLibrary();
  const doc = orgTemplates();
  return { status: 200, body: {
    libraryVersion: lib.version, templatesVersion: doc.version,
    families: lib.families, responsibilities: lib.responsibilities,
    functions: lib.functions.map((f) => ({ code: f.code, family: f.family, fr: f.fr, responsibilities: f.responsibilities, authorityRequired: f.authorityRequired || null, coordinationOnly: f.coordinationOnly === true })),
    hybrids: lib.hybrids,
    templates: doc.templates.map((t) => ({ key: t.key, fr: t.fr, description: t.description, authorityRequired: t.authorityRequired || null, units: t.units.length, services: t.services.length, functions: t.functions,
      setup: (({ steps, requiredFields, autoFilledFields }) => ({ steps, requiredFields, autoFilledFields }))(measureSetupComplexity(t)) })),
    exceptionCodes: EXCEPTION_CODES, unitKinds: UNIT_KINDS, unitRoles: UNIT_ROLES, assignmentKinds: ASSIGNMENT_KINDS,
  } };
}

/**
 * Absences and replacements (directive 03 §9, addendum 02 §5): member absences (no reason text), structure closures, and the temporary / replacement
 * assignments around them, with whether each absence is covered by a replacement over its whole window.
 * @param {ProCtx} proCtx @param {{ now?: Date, days?: number }} [opts] @param {Runner} [database] @returns {Promise<Out>}
 */
export async function absencesView(proCtx, { now = new Date(), days = 60 } = {}, database = defaultDb) {
  if (!(await caseworkSchemaInstalled(database))) return { status: 200, body: { available: false } };
  if (!(await canReadOrganisation(proCtx, database))) return fail('ORGANISATION_MANAGERS_ONLY', 403);
  const sid = proCtx.structureId;
  const from = new Date(now.getTime() - 86_400_000); const to = new Date(now.getTime() + days * 86_400_000);
  const absences = rowsOf(await database.execute(sql`SELECT id, "proUserId", "startAt", "endAt" FROM "ProTimeOff" WHERE "structureId" = ${sid} AND "endAt" > ${from} AND "startAt" < ${to} ORDER BY "startAt", id`));
  const cover = rowsOf(await database.execute(sql`SELECT id, "orgUnitId", "proUserId", "replacesProUserId", "assignmentKind", "validFrom", "validTo" FROM "OrgUnitMember"
    WHERE "structureId" = ${sid} AND "assignmentKind" IN ('TEMPORARY', 'REPLACEMENT') AND "validTo" > ${from} AND "validFrom" < ${to} ORDER BY "validFrom", id`));
  // R11-H (AUD-123): a unit manager sees the absences of their units' members (and the structure closures), not every colleague's
  const scope = await managerScope(proCtx, database, { now });
  const covered = (/** @type {any} */ a) => a.proUserId !== null && cover.some((c) => c.replacesProUserId === a.proUserId
    && new Date(c.validFrom).getTime() <= new Date(a.startAt).getTime() && new Date(c.validTo).getTime() >= new Date(a.endAt).getTime());
  return { status: 200, body: { available: true, from, to, scope: scope ? 'UNITS' : 'STRUCTURE',
    absences: absences.filter((a) => !scope || a.proUserId === null || scope.memberIds.has(String(a.proUserId))).map((a) => ({ id: a.id, proUserId: a.proUserId, closure: a.proUserId === null, startAt: a.startAt, endAt: a.endAt, covered: covered(a) })),
    assignments: scope ? cover.filter((c) => scope.unitIds.has(String(c.orgUnitId))) : cover } };
}

/* --------------------------------------------------------------------------------------------------------------------------------- readiness */

/**
 * Readiness checks of the configuration (directive 03 §14; addendum 02 §3 « never interpret an empty service selection as unrestricted eligibility »).
 * Eligibility is computed by the ALLOCATION ENGINE's own module (evaluateTeamV2), so the screen and the booking can never disagree. Nothing here
 * blocks saving: an incomplete configuration is safe (the engine refuses what is not configured), the checks say what is missing.
 * @param {string} structureId @param {{ now?: Date }} [opts] @param {Runner} [database]
 */
export async function readinessChecks(structureId, { now = new Date() } = {}, database = defaultDb) {
  const config = await readBookingConfig(structureId, database);
  const members = await activeMembers(structureId, database);
  const ids = members.map((m) => String(m.id));
  const fns = rowsOf(await database.execute(sql`SELECT "proUserId" AS pro, "functionCode" AS code, "confirmedAt" AS c FROM "ProUserFunction"
    WHERE "structureId" = ${structureId} AND "validFrom" <= ${now} AND ("validTo" IS NULL OR "validTo" > ${now})`));
  const inUnit = new Set(rowsOf(await database.execute(sql`SELECT DISTINCT "proUserId" AS pro FROM "OrgUnitMember"
    WHERE "structureId" = ${structureId} AND "validFrom" <= ${now} AND ("validTo" IS NULL OR "validTo" > ${now})`)).map((r) => String(r.pro)));
  const services = rowsOf(await database.execute(sql`SELECT id, name, "isActive" FROM "ProRdvService" WHERE "structureId" = ${structureId} ORDER BY name, id`));
  const settings = await orgSettings(structureId, database);
  const confirmedBy = new Map();
  for (const f of fns) if (f.c && !String(f.code).startsWith('resp.')) { const s = confirmedBy.get(String(f.pro)) || new Set(); s.add(String(f.code)); confirmedBy.set(String(f.pro), s); }
  /** @type {Array<{ code: string, severity: 'BLOCKING' | 'WARNING' | 'INFO', items: string[] }>} */
  const checks = [];
  const add = (/** @type {string} */ code, /** @type {'BLOCKING' | 'WARNING' | 'INFO'} */ severity, /** @type {string[]} */ items) => { if (items.length) checks.push({ code, severity, items }); };
  if (!settings.orgTemplate) checks.push({ code: 'TEMPLATE_NOT_CHOSEN', severity: 'INFO', items: [] });
  add('MEMBERS_WITHOUT_FUNCTIONS', 'WARNING', ids.filter((id) => !confirmedBy.has(id)));
  add('FUNCTIONS_NOT_CONFIRMED', 'WARNING', [...new Set(fns.filter((f) => !f.c).map((f) => String(f.pro)))]);
  add('MEMBERS_WITHOUT_UNIT', 'INFO', ids.filter((id) => !inUnit.has(id)));
  add('MEMBERS_WITHOUT_MFA', 'WARNING', members.filter((m) => m.mfa !== true).map((m) => String(m.id)));
  add('SERVICE_DRAFTS_INACTIVE', 'INFO', services.filter((s) => !s.isActive && settings.serviceTaxonomy[s.id]).map((s) => String(s.id)));
  const active = services.filter((s) => s.isActive);
  add('SERVICES_WITHOUT_FUNCTION_MAPPING', 'WARNING', active.filter((s) => !(config.services[s.id]?.requiredFunctions || []).length).map((s) => String(s.id)));
  add('SERVICES_WITHOUT_TAXONOMY', 'INFO', active.filter((s) => !Array.isArray(settings.serviceTaxonomy[s.id]) || !settings.serviceTaxonomy[s.id].length).map((s) => String(s.id)));
  add('MEMBERS_WITH_UNCONFIRMED_EMPTY_SCOPE', 'WARNING', unconfirmedServiceScopes(config).filter((id) => ids.includes(id)));
  /** @type {Array<{ serviceId: string, memberIds: string[] }>} */
  const poolSuggestions = [];
  if (!config.team.enabled) checks.push({ code: 'TEAM_ALLOCATION_OFF', severity: 'INFO', items: [] });
  else {
    const none = [];
    for (const s of active) {
      const { eligible } = await evaluateTeamV2(database, { structureId, serviceId: String(s.id), mode: null, config, at: now });
      if (!eligible.length) none.push(String(s.id));
    }
    add('SERVICES_WITHOUT_ELIGIBLE_MEMBERS', 'BLOCKING', none);
  }
  // pools derived from CONFIRMED functions and the approved service mapping (addendum 02 §5): who holds a required function but does not serve it yet
  for (const s of services) {
    const required = config.services[s.id]?.requiredFunctions || [];
    if (!required.length) continue;
    const memberIds = ids.filter((id) => {
      const m = config.team.members[id];
      if (!m || !m.bookable || m.allServices === true || m.serviceIds.includes(String(s.id))) return false;
      if (!allocationV2(config) && m.serviceIds.length === 0) return false;   // R42 meaning: already serves every service
      return required.some((c) => confirmedBy.get(id)?.has(c));
    });
    if (memberIds.length) poolSuggestions.push({ serviceId: String(s.id), memberIds });
  }
  const services_ = services.map((s) => ({ id: s.id, name: s.name, isActive: s.isActive === true, requiredFunctions: config.services[s.id]?.requiredFunctions || [], domains: settings.serviceTaxonomy[s.id] || [] }));
  return { ready: !checks.some((c) => c.severity === 'BLOCKING'), checks, poolSuggestions, services: services_, engine: config.allocation.engine, teamAllocation: config.team.enabled };
}

/** @param {ProCtx} proCtx @param {Runner} [database] @returns {Promise<Out>} */
export async function readinessView(proCtx, database = defaultDb) {
  if (!(await caseworkSchemaInstalled(database))) return { status: 200, body: { available: false } };
  if (!(await canReadOrganisation(proCtx, database))) return fail('ORGANISATION_MANAGERS_ONLY', 403);
  return { status: 200, body: { available: true, ...(await readinessChecks(proCtx.structureId, {}, database)) } };
}

/* --------------------------------------------------------------------------------------------------------------------------------- templates */

/** existing units / services / template choice, as the plan needs them @param {string} structureId @param {Runner} runner */
async function planInput(structureId, runner) {
  const units = rowsOf(await runner.execute(sql`SELECT id, "parentId", kind, name, "isActive" FROM "OrgUnit" WHERE "structureId" = ${structureId} ORDER BY id`))
    .map((u) => ({ id: String(u.id), parentId: u.parentId ? String(u.parentId) : null, kind: String(u.kind), name: String(u.name), isActive: u.isActive === true }));
  const services = rowsOf(await runner.execute(sql`SELECT id, name, "isActive" FROM "ProRdvService" WHERE "structureId" = ${structureId} ORDER BY id`))
    .map((s) => ({ id: String(s.id), name: String(s.name), isActive: s.isActive === true }));
  return { units, services, orgTemplate: (await orgSettings(structureId, runner)).orgTemplate };
}

/** @param {unknown} v @returns {string[] | null} */
const listOrNull = (v) => (Array.isArray(v) ? v.filter((x) => typeof x === 'string').slice(0, 50) : typeof v === 'string' && v ? v.split(',').slice(0, 50) : null);

/**
 * Preview of a template: what would be created (units, inactive service drafts) and what stays as it is.
 * @param {ProCtx} proCtx @param {{ key?: unknown, units?: unknown, services?: unknown }} q @param {Runner} [database] @returns {Promise<Out>}
 */
export async function templatePreview(proCtx, q, database = defaultDb) {
  if (!(await caseworkSchemaInstalled(database))) return fail('ORGANISATION_UNAVAILABLE', 503);
  if (!isStructureAdmin(proCtx)) return fail('STRUCTURE_ADMIN_ONLY', 403);
  const authorities = await structureAuthorities(proCtx.structureId, database);
  const plan = planTemplate({ doc: orgTemplates(), key: String(q.key || ''), existing: await planInput(proCtx.structureId, database),
    selection: { units: listOrNull(q.units), services: listOrNull(q.services) }, authorities });
  if (!plan.ok) return fail(plan.code, 404);
  return { status: 200, body: { plan } };
}

/**
 * Apply a template after an explicit confirmation. Non-destructive (see src/lib/proOrgTemplatePlan.js): creates missing units and INACTIVE service drafts,
 * maps the new drafts to the suggested functions and taxonomy, records the template choice; changes nothing that exists. Refuses a stale preview.
 * Idempotent: a second apply of the same template creates nothing. One transaction, the structure row locked (two applies cannot interleave).
 * @param {ProCtx} proCtx @param {Record<string, any>} body @param {string | null} ip @param {Runner} [database] @returns {Promise<Out>}
 */
export async function templateApply(proCtx, body, ip, database = defaultDb) {
  if (!(await caseworkSchemaInstalled(database))) return fail('ORGANISATION_UNAVAILABLE', 503);
  if (!isStructureAdmin(proCtx)) return fail('STRUCTURE_ADMIN_ONLY', 403);
  if (body.confirm !== true) return fail('CONFIRMATION_REQUIRED');
  const doc = orgTemplates();
  if (body.version !== undefined && body.version !== doc.version) return fail('TEMPLATE_VERSION_CHANGED', 409, { version: doc.version });
  const sid = proCtx.structureId;
  const authorities = await structureAuthorities(sid, database);
  const mapFunctions = body.mapFunctions !== false;
  const result = await database.transaction(async (/** @type {any} */ tx) => {
    await tx.execute(sql`SELECT id FROM "Structure" WHERE id = ${sid} FOR UPDATE`);
    const plan = planTemplate({ doc, key: String(body.key || ''), existing: await planInput(sid, tx), selection: { units: listOrNull(body.units), services: listOrNull(body.services) }, authorities });
    if (!plan.ok) return fail(plan.code, 404);
    if (plan.authorityMissing) return fail('AUTHORITY_NOT_VERIFIED', 409, { authority: plan.authorityRequired });
    if (typeof body.hash === 'string' && body.hash !== plan.hash) return fail('PREVIEW_STALE', 409, { plan });
    /** @type {Map<string, string>} */
    const ids = new Map();
    for (const u of plan.units) if (u.existingId) ids.set(u.ref, u.existingId);
    let unitsCreated = 0;
    for (const u of plan.units) {
      if (u.action !== 'CREATE') continue;
      const id = crypto.randomUUID();
      const parentId = u.parentRef ? ids.get(u.parentRef) || null : null;
      await tx.execute(sql`INSERT INTO "OrgUnit" (id, "structureId", "parentId", kind, name, "isActive", "updatedAt") VALUES (${id}, ${sid}, ${parentId}, ${u.kind}, ${u.name}, true, now())`);
      ids.set(u.ref, id);
      unitsCreated += 1;
    }
    /** @type {Array<{ id: string, label: string, functions: string[], domains: string[] }>} */
    const created = [];
    for (const s of plan.services) {
      if (s.action !== 'CREATE_INACTIVE') continue;
      const id = crypto.randomUUID();
      await tx.execute(sql`INSERT INTO "ProRdvService" (id, "structureId", name, "durationMinutes", "bufferBeforeMinutes", "bufferAfterMinutes", "isActive", modes, "updatedAt")
        VALUES (${id}, ${sid}, ${s.name}, ${s.durationMinutes}, 0, 0, false, ${`{${s.modes.join(',')}}`}::text[], now())`);
      created.push({ id, label: s.label, functions: s.functions, domains: s.domains });
    }
    if (created.length && mapFunctions) {
      const config = await readBookingConfig(sid, tx);
      for (const c of created) config.services[c.id] = { ...(config.services[c.id] || {}), requiredFunctions: c.functions.slice(0, 20) };
      await writeBookingConfig(sid, config, tx);
    }
    const taxonomy = Object.fromEntries(created.map((c) => [c.id, c.domains]));
    const choice = { key: plan.templateKey, version: plan.templateVersion, appliedAt: new Date().toISOString(), appliedBy: proCtx.userId };
    // the template choice is recorded (KEEP leaves it as it is); the taxonomy of the NEW drafts is added, never replacing an existing entry
    await tx.execute(sql`UPDATE "Structure" SET settings_json = jsonb_set(jsonb_set(coalesce(settings_json, '{}'::jsonb), '{serviceTaxonomy}',
        ${JSON.stringify(taxonomy)}::jsonb || coalesce(settings_json -> 'serviceTaxonomy', '{}'::jsonb), true),
        '{orgTemplate}', CASE WHEN ${plan.templateChoice.action} = 'KEEP' THEN settings_json -> 'orgTemplate' ELSE ${JSON.stringify(choice)}::jsonb END, true), "updatedAt" = now() WHERE id = ${sid}`);
    return { status: 200, body: { ok: true, templateKey: plan.templateKey, templateVersion: plan.templateVersion, unitsCreated, servicesCreated: created.length,
      createdServiceIds: created.map((c) => c.id), templateChoice: plan.templateChoice.action, mappedFunctions: Boolean(created.length && mapFunctions) } };
  });
  if (result.status === 200) {
    await logProAudit('ORG_TEMPLATE_APPLIED', proCtx.userId, sid, { templateKey: result.body.templateKey, templateVersion: result.body.templateVersion,
      unitsCreated: result.body.unitsCreated, servicesCreated: result.body.servicesCreated, choice: result.body.templateChoice }, ip);
  }
  return result;
}

/* ------------------------------------------------------------------------------------------------------------------------------------- units */

/** a member of this structure (any status unless `active`) @param {Runner} runner @param {string} sid @param {unknown} id @param {boolean} [active] */
async function memberOf(runner, sid, id, active = true) {
  if (typeof id !== 'string' || !ID.test(id)) return null;
  const [m] = rowsOf(await runner.execute(sql`SELECT id, upper(role) AS role, status FROM "ProUser" WHERE id = ${id} AND "structureId" = ${sid}`));
  if (!m) return null;
  if (active && (m.status !== 'active' || !['PRO', 'STRUCTURE_ADMIN'].includes(m.role))) return null;
  return m;
}

/** @param {Runner} runner @param {string} sid @param {unknown} id */
async function unitOf(runner, sid, id) {
  if (typeof id !== 'string' || !ID.test(id)) return null;
  const [u] = rowsOf(await runner.execute(sql`SELECT id, "parentId", kind, name, "isActive" FROM "OrgUnit" WHERE id = ${id} AND "structureId" = ${sid}`));
  return u || null;
}

/** @param {unknown} v */
const cleanName = (v) => (typeof v === 'string' ? v.normalize('NFC').replace(/\s+/g, ' ').trim() : '');
/** @param {string} name */
const badName = (name) => !name || name.length > 160 || /[<>]/.test(name);

/**
 * Create or update a unit (name, parent, active). Deactivating a unit that still has current members needs `endMemberships: true` (they end now).
 * @param {ProCtx} proCtx @param {Record<string, any>} body @param {string | null} ip @param {Runner} [database] @returns {Promise<Out>}
 */
export async function upsertUnit(proCtx, body, ip, database = defaultDb) {
  const sid = proCtx.structureId;
  const name = cleanName(body.name);
  if (body.id === undefined) {
    if (!UNIT_KINDS.includes(body.kind)) return fail('INVALID_KIND');
    if (badName(name)) return fail('INVALID_NAME');
    const siret = body.siret ? String(body.siret).replace(/\s/g, '') : null;
    const finess = body.finessEt ? String(body.finessEt).trim().toUpperCase() : null;
    if (siret && !/^\d{14}$/.test(siret)) return fail('INVALID_SIRET');
    if (finess && !/^[0-9][0-9AB][0-9]{7}$/.test(finess)) return fail('INVALID_FINESS');
    if (body.parentId && !(await unitOf(database, sid, body.parentId))) return fail('NOT_FOUND', 404);
    const id = crypto.randomUUID();
    await database.execute(sql`INSERT INTO "OrgUnit" (id, "structureId", "parentId", kind, name, siret, "finessEt", "isActive", "updatedAt")
      VALUES (${id}, ${sid}, ${body.parentId || null}, ${body.kind}, ${name}, ${siret}, ${finess}, true, now())`);
    await logProAudit('ORG_UNIT_CREATED', proCtx.userId, sid, { unitId: id, kind: body.kind }, ip);
    return { status: 201, body: { ok: true, id } };
  }
  const unit = await unitOf(database, sid, body.id);
  if (!unit) return fail('NOT_FOUND', 404);
  if (body.name !== undefined && badName(name)) return fail('INVALID_NAME');
  return database.transaction(async (/** @type {any} */ tx) => {
    let parentId = unit.parentId;
    if (body.parentId !== undefined) {
      parentId = body.parentId || null;
      if (parentId) {
        if (!(await unitOf(tx, sid, parentId))) return fail('NOT_FOUND', 404);
        // no cycle: the new parent must not be the unit or one of its descendants
        let cur = parentId; let depth = 0;
        while (cur && depth < 32) {
          if (cur === unit.id) return fail('UNIT_CYCLE', 409);
          const [p] = rowsOf(await tx.execute(sql`SELECT "parentId" FROM "OrgUnit" WHERE id = ${cur} AND "structureId" = ${sid}`));
          cur = p?.parentId || null; depth += 1;
        }
      }
    }
    let ended = 0;
    if (body.isActive === false && unit.isActive) {
      const [{ n }] = rowsOf(await tx.execute(sql`SELECT count(*)::int AS n FROM "OrgUnitMember" WHERE "orgUnitId" = ${unit.id} AND "structureId" = ${sid} AND ("validTo" IS NULL OR "validTo" > now())`));
      if (n > 0 && body.endMemberships !== true) return fail('UNIT_HAS_MEMBERS', 409, { members: n });
      ended = await endMemberships(tx, sql`"orgUnitId" = ${unit.id} AND "structureId" = ${sid}`);
    }
    await tx.execute(sql`UPDATE "OrgUnit" SET name = ${body.name !== undefined ? name : unit.name}, "parentId" = ${parentId},
      "isActive" = ${body.isActive === undefined ? unit.isActive : body.isActive === true}, "updatedAt" = now() WHERE id = ${unit.id} AND "structureId" = ${sid}`);
    await logProAudit('ORG_UNIT_UPDATED', proCtx.userId, sid, { unitId: unit.id, moved: parentId !== unit.parentId, active: body.isActive === undefined ? unit.isActive : body.isActive === true, membershipsEnded: ended }, ip);
    return { status: 200, body: { ok: true, id: unit.id, membershipsEnded: ended } };
  });
}

/* ------------------------------------------------------------------------------------------------------------------------------- memberships */

/** @param {unknown} v @param {Date | null} fallback @returns {Date | null | undefined} undefined = invalid */
function dateOr(v, fallback) {
  if (v === undefined || v === null || v === '') return fallback;
  const d = new Date(String(v));
  return Number.isNaN(d.getTime()) ? undefined : d;
}

/**
 * Add a member to a unit: role in the unit, permanent / temporary / replacement assignment with its validity window. A COORDINATOR or MANAGER role is
 * a PERMISSION (allocation coordination, fairness view, organisation reading): only the administrator grants it, explicitly, and it is journaled.
 * @param {ProCtx} proCtx @param {Record<string, any>} body @param {string | null} ip @param {Runner} [database] @returns {Promise<Out>}
 */
export async function assignMember(proCtx, body, ip, database = defaultDb) {
  const sid = proCtx.structureId;
  const unit = await unitOf(database, sid, body.unitId);
  if (!unit) return fail('NOT_FOUND', 404);
  if (!unit.isActive) return fail('UNIT_INACTIVE', 409);
  if (!(await memberOf(database, sid, body.proUserId))) return fail('NOT_FOUND', 404);
  const role = body.roleInUnit === undefined ? 'MEMBER' : body.roleInUnit;
  const kind = body.assignmentKind === undefined ? 'PERMANENT' : body.assignmentKind;
  if (!UNIT_ROLES.includes(role)) return fail('INVALID_ROLE');
  if (!ASSIGNMENT_KINDS.includes(kind)) return fail('INVALID_ASSIGNMENT_KIND');
  const from = dateOr(body.validFrom, new Date());
  const to = dateOr(body.validTo, null);
  if (from === undefined || to === undefined || !from) return fail('INVALID_DATE');
  if (to && to.getTime() <= from.getTime()) return fail('INVALID_WINDOW');
  if (kind !== 'PERMANENT' && !to) return fail('END_DATE_REQUIRED');
  if (to && kind !== 'PERMANENT' && to.getTime() - from.getTime() > MAX_WINDOW_MS) return fail('WINDOW_TOO_LONG');
  let replaces = null;
  if (body.replacesProUserId) {
    if (body.replacesProUserId === body.proUserId) return fail('INVALID_REPLACEMENT');
    if (!(await memberOf(database, sid, body.replacesProUserId, false))) return fail('NOT_FOUND', 404);
    replaces = String(body.replacesProUserId);
  }
  if (kind === 'REPLACEMENT' && !replaces) return fail('REPLACED_MEMBER_REQUIRED');
  const id = crypto.randomUUID();
  try {
    await database.execute(sql`INSERT INTO "OrgUnitMember" (id, "structureId", "orgUnitId", "proUserId", "roleInUnit", "assignmentKind", "replacesProUserId", "validFrom", "validTo", "createdByProUserId", "updatedAt")
      VALUES (${id}, ${sid}, ${unit.id}, ${String(body.proUserId)}, ${role}, ${kind}, ${replaces}, ${from}, ${to}, ${proCtx.userId}, now())`);
  } catch (/** @type {any} */ error) {
    if ((error?.cause?.code || error?.code) === '23505') return fail('ALREADY_MEMBER', 409);
    throw error;
  }
  await logProAudit(role === 'MEMBER' ? 'ORG_MEMBERSHIP_ADDED' : 'ORG_UNIT_ROLE_GRANTED', proCtx.userId, sid,
    { membershipId: id, unitId: unit.id, targetUserId: String(body.proUserId), roleInUnit: role, assignmentKind: kind, replaces: Boolean(replaces) }, ip);
  return { status: 201, body: { ok: true, id } };
}

/**
 * End memberships matching `where` now: a window that has started ends at now (never before its start, CHECK validTo > validFrom); one that has not
 * started yet is removed (it never applied). Returns how many.
 * @param {Runner} runner @param {any} where an sql fragment (already bound to the structure)
 */
async function endMemberships(runner, where) {
  const ended = (await runner.execute(sql`UPDATE "OrgUnitMember" SET "validTo" = GREATEST(now(), "validFrom" + interval '1 millisecond'), "updatedAt" = now()
    WHERE ${where} AND "validFrom" <= now() AND ("validTo" IS NULL OR "validTo" > now())`)).rowCount ?? 0;
  const future = (await runner.execute(sql`DELETE FROM "OrgUnitMember" WHERE ${where} AND "validFrom" > now()`)).rowCount ?? 0;
  return ended + future;
}

/** same for functions @param {Runner} runner @param {any} where */
async function endFunctions(runner, where) {
  const ended = (await runner.execute(sql`UPDATE "ProUserFunction" SET "validTo" = GREATEST(now(), "validFrom" + interval '1 millisecond'), "isPrimary" = false, "updatedAt" = now()
    WHERE ${where} AND "validFrom" <= now() AND ("validTo" IS NULL OR "validTo" > now())`)).rowCount ?? 0;
  const future = (await runner.execute(sql`DELETE FROM "ProUserFunction" WHERE ${where} AND "validFrom" > now()`)).rowCount ?? 0;
  return ended + future;
}

/** @param {ProCtx} proCtx @param {Record<string, any>} body @param {string | null} ip @param {Runner} [database] @returns {Promise<Out>} */
export async function endMembership(proCtx, body, ip, database = defaultDb) {
  const sid = proCtx.structureId;
  if (typeof body.membershipId !== 'string' || !ID.test(body.membershipId)) return fail('NOT_FOUND', 404);
  const n = await endMemberships(database, sql`id = ${body.membershipId} AND "structureId" = ${sid}`);
  if (!n) return fail('NOT_FOUND', 404);
  await logProAudit('ORG_MEMBERSHIP_ENDED', proCtx.userId, sid, { membershipId: body.membershipId }, ip);
  return { status: 200, body: { ok: true } };
}

/* --------------------------------------------------------------------------------------------------------------------------------- functions */

/**
 * Assign functions / responsibilities to one or several members (bulk), optionally confirming them; end some. Multiple per member (hybrid roles).
 * Rules: codes from the library only; an MJPM function needs the structure's verified authority; a function outside the structure's template, or more
 * than MAX_FUNCTIONS live functions, needs a controlled exception code (journaled). Assigning is never a permission: allocation reads only CONFIRMED
 * functions (confirm: true — the administrator's explicit statement that the member actually exercises them).
 * @param {ProCtx} proCtx @param {Record<string, any>} body { proUserIds: string[], add?: string[], primary?: string, remove?: string[], confirm?: boolean, exceptionCode?: string }
 * @param {string | null} ip @param {Runner} [database] @returns {Promise<Out>}
 */
export async function setFunctions(proCtx, body, ip, database = defaultDb) {
  const sid = proCtx.structureId;
  const targets = Array.isArray(body.proUserIds) ? [...new Set(body.proUserIds.filter((x) => typeof x === 'string'))].slice(0, 200) : [];
  if (!targets.length) return fail('MEMBERS_REQUIRED');
  const add = Array.isArray(body.add) ? [...new Set(body.add.filter((x) => typeof x === 'string'))].slice(0, 12) : [];
  const remove = Array.isArray(body.remove) ? [...new Set(body.remove.filter((x) => typeof x === 'string'))].slice(0, 40) : [];
  const unknown = [...add, ...remove].filter((c) => !libraryFunction(c) && !libraryResponsibility(c));
  if (unknown.length) return fail('UNKNOWN_FUNCTION', 400, { codes: unknown });
  if (body.primary !== undefined && body.primary !== null && !add.includes(body.primary) && !libraryFunction(String(body.primary))) return fail('INVALID_PRIMARY');
  if (body.primary && String(body.primary).startsWith('resp.')) return fail('INVALID_PRIMARY');
  const authorities = await structureAuthorities(sid, database);
  const needsAuthority = add.filter((c) => libraryFunction(c)?.authorityRequired && !authorities.includes(String(libraryFunction(c)?.authorityRequired)));
  if (needsAuthority.length) return fail('AUTHORITY_NOT_VERIFIED', 409, { codes: needsAuthority });
  const settings = await orgSettings(sid, database);
  const template = orgTemplate(settings.orgTemplate?.key);
  const outside = template ? add.filter((c) => !c.startsWith('resp.') && !template.functions.includes(c)) : [];
  const exception = typeof body.exceptionCode === 'string' && EXCEPTION_CODES.includes(body.exceptionCode) ? body.exceptionCode : null;
  if (body.exceptionCode !== undefined && body.exceptionCode !== null && !exception) return fail('INVALID_EXCEPTION_CODE');
  const version = occupationLibrary().version;
  const result = await database.transaction(async (/** @type {any} */ tx) => {
    for (const t of targets) if (!(await memberOf(tx, sid, t))) return fail('NOT_FOUND', 404);
    // lock the targets' rows: two administrators editing the same member serialise (counts and the primary stay consistent)
    await tx.execute(sql`SELECT id FROM "ProUser" WHERE "structureId" = ${sid} AND id = ANY(${`{${targets.join(',')}}`}::text[]) FOR UPDATE`);
    const tooMany = [];
    for (const t of targets) {
      const live = rowsOf(await tx.execute(sql`SELECT "functionCode" AS c FROM "ProUserFunction" WHERE "proUserId" = ${t} AND "structureId" = ${sid} AND "validTo" IS NULL`)).map((r) => String(r.c));
      const after = new Set([...live.filter((c) => !remove.includes(c)), ...add].filter((c) => !c.startsWith('resp.')));
      if (after.size > MAX_FUNCTIONS) tooMany.push(t);
    }
    if ((outside.length || tooMany.length) && !exception) return fail('EXCEPTION_REQUIRED', 409, { outsideTemplate: outside, tooManyFunctions: tooMany, exceptionCodes: EXCEPTION_CODES });
    let added = 0; let ended = 0; let confirmed = 0;
    for (const t of targets) {
      if (remove.length) ended += await endFunctions(tx, sql`"proUserId" = ${t} AND "structureId" = ${sid} AND "functionCode" = ANY(${`{${remove.join(',')}}`}::text[])`);
      for (const c of add) {
        const r = await tx.execute(sql`INSERT INTO "ProUserFunction" (id, "structureId", "proUserId", "functionCode", "libraryVersion", "isPrimary", "confirmedByProUserId", "confirmedAt", "updatedAt")
          VALUES (${crypto.randomUUID()}, ${sid}, ${t}, ${c}, ${version}, false, ${body.confirm === true ? proCtx.userId : null}, ${body.confirm === true ? new Date() : null}, now())
          ON CONFLICT ("proUserId", "functionCode") WHERE "validTo" IS NULL DO NOTHING`);
        added += r.rowCount ?? 0;
      }
      if (body.confirm === true && add.length) {
        confirmed += (await tx.execute(sql`UPDATE "ProUserFunction" SET "confirmedAt" = now(), "confirmedByProUserId" = ${proCtx.userId}, "updatedAt" = now()
          WHERE "proUserId" = ${t} AND "structureId" = ${sid} AND "validTo" IS NULL AND "confirmedAt" IS NULL AND "functionCode" = ANY(${`{${add.join(',')}}`}::text[])`)).rowCount ?? 0;
      }
      if (body.primary) {
        await tx.execute(sql`UPDATE "ProUserFunction" SET "isPrimary" = false, "updatedAt" = now() WHERE "proUserId" = ${t} AND "structureId" = ${sid} AND "isPrimary"`);
        await tx.execute(sql`UPDATE "ProUserFunction" SET "isPrimary" = true, "updatedAt" = now() WHERE "proUserId" = ${t} AND "structureId" = ${sid} AND "validTo" IS NULL AND "functionCode" = ${String(body.primary)}`);
      }
    }
    return { status: 200, body: { ok: true, added, ended, confirmed, members: targets.length } };
  });
  if (result.status === 200) {
    await logProAudit('ORG_FUNCTIONS_SET', proCtx.userId, sid, { members: targets.length, added: result.body.added, ended: result.body.ended, confirmed: result.body.confirmed,
      codes: add.join(',').slice(0, 400) || null, removed: remove.join(',').slice(0, 400) || null }, ip);
    if (exception) await logProAudit('ORG_FUNCTION_EXCEPTION', proCtx.userId, sid, { exceptionCode: exception, members: targets.length, outsideTemplate: outside.join(',').slice(0, 400) || null }, ip);
  }
  return result;
}

/**
 * Confirm the pending functions of members (bulk). `all: true` confirms every pending function of the structure.
 * @param {ProCtx} proCtx @param {Record<string, any>} body @param {string | null} ip @param {Runner} [database] @returns {Promise<Out>}
 */
export async function confirmFunctions(proCtx, body, ip, database = defaultDb) {
  const sid = proCtx.structureId;
  const targets = Array.isArray(body.proUserIds) ? body.proUserIds.filter((/** @type {unknown} */ x) => typeof x === 'string' && ID.test(String(x))).slice(0, 200) : [];
  if (!targets.length && body.all !== true) return fail('MEMBERS_REQUIRED');
  const scope = body.all === true ? sql`TRUE` : sql`"proUserId" = ANY(${`{${targets.join(',')}}`}::text[])`;
  const n = (await database.execute(sql`UPDATE "ProUserFunction" f SET "confirmedAt" = now(), "confirmedByProUserId" = ${proCtx.userId}, "updatedAt" = now()
    WHERE f."structureId" = ${sid} AND ${scope} AND f."confirmedAt" IS NULL AND f."validTo" IS NULL
      AND EXISTS (SELECT 1 FROM "ProUser" u WHERE u.id = f."proUserId" AND u."structureId" = ${sid} AND u.status = 'active')`)).rowCount ?? 0;
  await logProAudit('ORG_FUNCTIONS_CONFIRMED', proCtx.userId, sid, { confirmed: n, all: body.all === true }, ip);
  return { status: 200, body: { ok: true, confirmed: n } };
}

/* ------------------------------------------------------------------------------------------------------------------------- departure, closure */

/**
 * The allocation-side departure of a member (addendum 02 §5): their unit memberships, replacement assignments they hold, and their functions END now.
 * Assignments where they are the REPLACED colleague stay (a replacement covers an absence and ends on its own date). Case files are not touched here.
 * Used by the team screen's departure (api/_handlers/pro/team.js, in its transaction), by the « revoke » action of the organisation screen, and by the
 * organisation closure. No-op on a database without migration 0066.
 * @param {Runner} tx @param {string} structureId @param {string} proUserId @returns {Promise<{ memberships: number, functions: number }>}
 */
export async function endOrgLinksForMember(tx, structureId, proUserId) {
  const [has] = rowsOf(await tx.execute(sql`SELECT to_regclass('"OrgUnitMember"') IS NOT NULL AS ok`));
  if (has?.ok !== true) return { memberships: 0, functions: 0 };
  const memberships = await endMemberships(tx, sql`"structureId" = ${structureId} AND "proUserId" = ${proUserId}`);
  const functions = await endFunctions(tx, sql`"structureId" = ${structureId} AND "proUserId" = ${proUserId}`);
  return { memberships, functions };
}

/**
 * Organisation closure (ADR R11-0066 « organisation closure », blocking task of the first writer): every assignment and function ends, the members'
 * saved views are erased. Runs inside the closure transaction (api/_services/org-closure.js).
 * @param {Runner} tx @param {string} structureId @returns {Promise<{ memberships: number, functions: number, preferences: number }>}
 */
export async function endOrgLinksForStructure(tx, structureId) {
  const [has] = rowsOf(await tx.execute(sql`SELECT to_regclass('"OrgUnitMember"') IS NOT NULL AS ok`));
  if (has?.ok !== true) return { memberships: 0, functions: 0, preferences: 0 };
  const memberships = await endMemberships(tx, sql`"structureId" = ${structureId}`);
  const functions = await endFunctions(tx, sql`"structureId" = ${structureId}`);
  const preferences = (await tx.execute(sql`DELETE FROM "ProWorkspacePreference" WHERE "structureId" = ${structureId}`)).rowCount ?? 0;
  await tx.execute(sql`UPDATE "OrgUnit" SET "isActive" = false, "updatedAt" = now() WHERE "structureId" = ${structureId} AND "isActive"`);
  return { memberships, functions, preferences };
}

/**
 * « Retirer de l'organisation interne »: the member keeps their account (the team screen disables accounts) but leaves every unit and function now.
 * @param {ProCtx} proCtx @param {Record<string, any>} body @param {string | null} ip @param {Runner} [database] @returns {Promise<Out>}
 */
export async function revokeMember(proCtx, body, ip, database = defaultDb) {
  const sid = proCtx.structureId;
  if (!(await memberOf(database, sid, body.proUserId, false))) return fail('NOT_FOUND', 404);
  const out = await database.transaction(async (/** @type {any} */ tx) => endOrgLinksForMember(tx, sid, String(body.proUserId)));
  await logProAudit('ORG_MEMBER_REVOKED', proCtx.userId, sid, { targetUserId: String(body.proUserId), ...out }, ip);
  return { status: 200, body: { ok: true, ...out } };
}

/**
 * Derive a service pool from confirmed functions (addendum 02 §5): add the service to the listed members' explicit service list in the booking
 * configuration. Only ADDS (never removes a service, never touches a member who already serves every service, never makes anyone bookable); each member
 * must hold, confirmed, one of the functions the service requires. Explicit administrator action.
 * @param {ProCtx} proCtx @param {Record<string, any>} body { serviceId, proUserIds } @param {string | null} ip @param {Runner} [database] @returns {Promise<Out>}
 */
export async function applyPool(proCtx, body, ip, database = defaultDb) {
  const sid = proCtx.structureId;
  const serviceId = typeof body.serviceId === 'string' && ID.test(body.serviceId) ? body.serviceId : '';
  const wanted = Array.isArray(body.proUserIds) ? body.proUserIds.filter((/** @type {unknown} */ x) => typeof x === 'string') : [];
  if (!serviceId || !wanted.length) return fail('INVALID_POOL');
  const result = await database.transaction(async (/** @type {any} */ tx) => {
    await tx.execute(sql`SELECT id FROM "Structure" WHERE id = ${sid} FOR UPDATE`);
    const [svc] = rowsOf(await tx.execute(sql`SELECT id FROM "ProRdvService" WHERE id = ${serviceId} AND "structureId" = ${sid}`));
    if (!svc) return fail('NOT_FOUND', 404);
    const { poolSuggestions } = await readinessChecks(sid, {}, tx);
    const allowed = new Set(poolSuggestions.find((p) => p.serviceId === serviceId)?.memberIds || []);
    const refused = wanted.filter((/** @type {string} */ m) => !allowed.has(m));
    if (refused.length) return fail('NOT_IN_POOL', 409, { members: refused });
    const config = await readBookingConfig(sid, tx);
    for (const m of wanted) config.team.members[m] = { ...config.team.members[m], serviceIds: [...new Set([...config.team.members[m].serviceIds, serviceId])] };
    await writeBookingConfig(sid, config, tx);
    return { status: 200, body: { ok: true, serviceId, added: wanted.length } };
  });
  if (result.status === 200) await logProAudit('ORG_SERVICE_POOL_APPLIED', proCtx.userId, sid, { serviceId, members: wanted.length }, ip);
  return result;
}

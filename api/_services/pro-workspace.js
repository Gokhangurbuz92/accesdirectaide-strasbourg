/**
 * R11-P (addendum 02 §1, directive 03 §6) — the composed workspace of one ADA Pro member and their saved preferences (ProWorkspacePreference, 0066).
 *
 * Inputs read on every request (nothing cached across members): the member's role and schedule delegation, their current unit roles, their CONFIRMED
 * functions valid now, the console modules this deployment serves (api/_utils/pro-modules.js), whether the structure runs the v2 allocation, the
 * structure's organisation template and its verified authorities. The composition itself is pure (src/lib/proWorkspaceComposition.js) and NEVER grants:
 * it only chooses and orders among items the member is already authorised to use. Preferences hold codes only (widget ids, saved views pointing at
 * authorised screens with allow-listed filter codes): no dossier content, no names (ADR R11-0066).
 *
 * The dashboard of the case engine (src/pages/pro/Dashboard.jsx, another workstream) can consume `dashboard.widgets` of GET /api/pro/workspace.
 */
import { sql } from 'drizzle-orm';
import { db as defaultDb } from '../../src/db/index.js';
import { AUTH_ROLE, logProAudit } from '../_utils/auth.js';
import { caseworkSchemaInstalled } from '../_utils/schema-features.js';
import { proModuleStates } from '../_utils/pro-modules.js';
import { composeWorkspace, sanitizeLayout, sanitizeSavedViews } from '../../src/lib/proWorkspaceComposition.js';
import { isAllocationCoordinator, isAllocationManager, allocationV2Active } from './rdv-allocation.js';
import { readBookingConfig } from './rdv-booking-config.js';
import { occupationLibrary, orgTemplate, orgTemplates } from '../lib/pro-workspace-library.js';
import { structureAuthorities } from './pro-org.js';

/** @typedef {{ userId: string, structureId: string, role: string }} ProCtx */
/** @type {(r: any) => any[]} */
const rowsOf = (r) => (Array.isArray(r?.rows) ? r.rows : Array.isArray(r) ? r : []);

/**
 * Everything the composition needs about this member, read now.
 * @param {ProCtx} proCtx @param {{ envVars?: Record<string, string | undefined>, now?: Date }} [opts] @param {any} [database]
 */
export async function workspaceInputs(proCtx, { envVars = process.env, now = new Date() } = {}, database = defaultDb) {
  const admin = proCtx.role === AUTH_ROLE.STRUCTURE_ADMIN || proCtx.role === AUTH_ROLE.SUPERADMIN;
  const installed = await caseworkSchemaInstalled(database);
  const manager = admin || (installed && (await isAllocationManager(proCtx, database)));
  const coordinator = manager || (await isAllocationCoordinator(proCtx, database));
  const modules = { ...proModuleStates(envVars) };
  const config = await readBookingConfig(proCtx.structureId, database);
  // the allocation widgets / tools make sense only where the structure really runs the v2 engine (opt-in + capability + 0066)
  modules.allocation = modules.allocation === true && (await allocationV2Active(config, database, envVars));
  modules.organisation = modules.organisation === true && installed;
  modules.workspace = modules.workspace === true && installed;
  if (!installed) return { installed, permissions: { admin, manager, coordinator }, modules, functions: [], template: null, authorities: [], preference: null };
  const functions = rowsOf(await database.execute(sql`SELECT "functionCode" AS code, "confirmedAt" IS NOT NULL AS confirmed, "isPrimary" AS "isPrimary" FROM "ProUserFunction"
    WHERE "proUserId" = ${proCtx.userId} AND "structureId" = ${proCtx.structureId} AND "validFrom" <= ${now} AND ("validTo" IS NULL OR "validTo" > ${now})
    ORDER BY "isPrimary" DESC, "createdAt", id`)).map((r) => ({ code: String(r.code), confirmed: r.confirmed === true, isPrimary: r.isPrimary === true }));
  const [s] = rowsOf(await database.execute(sql`SELECT settings_json -> 'orgTemplate' ->> 'key' AS k FROM "Structure" WHERE id = ${proCtx.structureId}`));
  const [pref] = rowsOf(await database.execute(sql`SELECT layout, "savedViews", "templateKey", "templateVersion", "updatedAt" FROM "ProWorkspacePreference"
    WHERE "proUserId" = ${proCtx.userId} AND "structureId" = ${proCtx.structureId}`));
  return { installed, permissions: { admin, manager, coordinator }, modules, functions, template: orgTemplate(s?.k || null), authorities: await structureAuthorities(proCtx.structureId, database), preference: pref || null };
}

/**
 * GET /api/pro/workspace: the composed layout + the saved preferences (already reduced to what is authorised now).
 * @param {ProCtx} proCtx @param {{ envVars?: Record<string, string | undefined> }} [opts] @param {any} [database]
 */
export async function workspaceView(proCtx, opts = {}, database = defaultDb) {
  const input = await workspaceInputs(proCtx, opts, database);
  const library = occupationLibrary();
  const composed = composeWorkspace({ library, functions: input.functions, permissions: input.permissions, modules: input.modules, template: input.template,
    authorities: input.authorities, layout: input.preference?.layout || null });
  const screens = composed.navigation.map((n) => n.id);
  const views = sanitizeSavedViews(input.preference?.savedViews || [], screens).views;
  const fr = new Map(library.functions.map((f) => [f.code, f.fr]));
  const rfr = new Map(library.responsibilities.map((r) => [r.code, r.fr]));
  return { status: 200, body: {
    available: input.installed,
    ...composed,
    functions: composed.functions.map((f) => ({ ...f, fr: fr.get(f.code) || rfr.get(f.code) || null })),
    responsibilities: composed.responsibilities.map((code) => ({ code, fr: rfr.get(code) || null })),
    template: input.template ? { key: input.template.key, version: orgTemplates().version } : null,
    preferences: { layout: sanitizeLayout(input.preference?.layout || null, composed.availableWidgets), savedViews: views, updatedAt: input.preference?.updatedAt || null },
    permissions: input.permissions,
  } };
}

/**
 * PUT /api/pro/workspace: save the member's own widget order / hidden widgets and saved views. Strict: a widget or a screen the member is not
 * authorised for, or a filter outside the allow-list, is refused (400) — personalisation is limited to authorised items.
 * @param {ProCtx} proCtx @param {Record<string, any>} body { layout?: { widgets?: string[], hidden?: string[] }, savedViews?: SavedView[] }
 * @param {string | null} ip @param {{ envVars?: Record<string, string | undefined> }} [opts] @param {any} [database]
 */
export async function saveWorkspacePreferences(proCtx, body, ip, opts = {}, database = defaultDb) {
  const input = await workspaceInputs(proCtx, opts, database);
  if (!input.installed) return { status: 503, body: { error: 'WORKSPACE_UNAVAILABLE', code: 'WORKSPACE_UNAVAILABLE' } };
  const composed = composeWorkspace({ library: occupationLibrary(), functions: input.functions, permissions: input.permissions, modules: input.modules, template: input.template, authorities: input.authorities });
  const current = { layout: input.preference?.layout || {}, savedViews: input.preference?.savedViews || [] };
  let layout = current.layout;
  if (body.layout !== undefined) {
    const raw = body.layout && typeof body.layout === 'object' && !Array.isArray(body.layout) ? body.layout : null;
    if (!raw) return { status: 400, body: { error: 'LAYOUT_INVALID', code: 'LAYOUT_INVALID' } };
    const asked = [...(Array.isArray(raw.widgets) ? raw.widgets : []), ...(Array.isArray(raw.hidden) ? raw.hidden : [])];
    const can = new Set(composed.availableWidgets);
    const refused = asked.filter((w) => typeof w !== 'string' || !can.has(w));
    if (refused.length) return { status: 400, body: { error: 'WIDGET_NOT_AUTHORISED', code: 'WIDGET_NOT_AUTHORISED', widgets: refused.map(String).slice(0, 20) } };
    layout = sanitizeLayout(raw, composed.availableWidgets);
  }
  let savedViews = current.savedViews;
  if (body.savedViews !== undefined) {
    const { views, problems } = sanitizeSavedViews(body.savedViews, composed.navigation.map((n) => n.id));
    if (problems.length) return { status: 400, body: { error: 'SAVED_VIEWS_INVALID', code: 'SAVED_VIEWS_INVALID', problems: [...new Set(problems)] } };
    // R11-H (AUD-207): the caseload's own saved views (casework-caseload.js, page 'cases') share this column — kept untouched by a workspace save
    savedViews = [...(Array.isArray(current.savedViews) ? current.savedViews : []).filter((x) => x && typeof x === 'object' && x.page === 'cases'), ...views];
  }
  const key = input.template?.key || null;
  const version = key ? orgTemplates().version : null;
  await database.execute(sql`INSERT INTO "ProWorkspacePreference" ("proUserId", "structureId", "templateKey", "templateVersion", layout, "savedViews", "updatedAt")
    VALUES (${proCtx.userId}, ${proCtx.structureId}, ${key}, ${version}, ${JSON.stringify(layout)}::jsonb, ${JSON.stringify(savedViews)}::jsonb, now())
    ON CONFLICT ("proUserId") DO UPDATE SET layout = EXCLUDED.layout, "savedViews" = EXCLUDED."savedViews", "templateKey" = EXCLUDED."templateKey",
      "templateVersion" = EXCLUDED."templateVersion", "updatedAt" = now()
    WHERE "ProWorkspacePreference"."structureId" = ${proCtx.structureId}`);
  await logProAudit('PRO_WORKSPACE_SAVED', proCtx.userId, proCtx.structureId, { widgets: Array.isArray(layout.widgets) ? layout.widgets.length : 0, views: savedViews.length }, ip);
  return { status: 200, body: { ok: true } };
}

// @ts-check
/**
 * R11-P (owner programme 01/12/2026, addendum 02 §1, directive 03 §6) — the PURE composition of an ADA Pro workspace:
 *
 *   (confirmed functions + permissions already held + console modules served + the structure's organisation template + saved preferences)
 *     → navigation (main entries / « other tools »), dashboard widgets, quick actions, tools, document templates.
 *
 * No database, no clock, no randomness: the same inputs give the same workspace. It runs on the server (api/_services/pro-workspace.js,
 * GET /api/pro/workspace); the console only renders the answer.
 *
 * Invariants (tests/unit/r11p-workspace-composition.test.js):
 *   - it NEVER grants: every item it returns is authorised by src/lib/proWorkspaceItems.js (module served AND permission held). A function, a
 *     template or a preference can only CHOOSE and ORDER among authorised items. Server-side checks of every route remain authoritative.
 *   - only functions CONFIRMED by the structure and valid now shape the workspace; a function that needs a verified authority (MJPM) shapes nothing
 *     until the structure holds it; an unknown code is ignored (reported).
 *   - several functions (hybrid roles) give the union, the primary function first; no function at all gives the full authorised navigation
 *     (nothing is hidden from a member whose functions are not configured yet).
 *   - personalisation is limited to authorised widgets; saved views point only at authorised screens with allow-listed filter codes.
 */
import { ALWAYS_PRIMARY, CATALOGUES, NAVIGATION_ITEMS, SHORTCUT_ITEMS, TOOL_ITEMS, TEMPLATE_ITEMS, WIDGET_ITEMS, authorised } from './proWorkspaceItems.js';

/** @typedef {import('./proWorkspaceItems.js').Permissions} Permissions */
/** @typedef {{ navigation: string[], widgets: string[], tools: string[], shortcuts: string[], templates: string[] }} WorkspaceDefaults */
/** @typedef {{ code: string, family: string, fr: string, responsibilities: string[], domains: string[], workspace: WorkspaceDefaults, authorityRequired?: string, coordinationOnly?: boolean, volunteer?: boolean }} LibraryFunction */
/** @typedef {{ version: string, functions: LibraryFunction[], responsibilities: Array<{ code: string, fr: string }> }} OccupationLibrary */
/** @typedef {{ key: string, dashboard?: string[], authorityRequired?: string }} OrgTemplate */
/** @typedef {{ code: string, confirmed: boolean, isPrimary?: boolean }} MemberFunction */
/** @typedef {{ widgets?: string[], hidden?: string[] }} Layout */
/** @typedef {{ id: string, name: string, screen: string, params: Record<string, string> }} SavedView */

/** the dashboard a member gets when neither functions nor a template say anything */
export const GENERIC_DASHBOARD = Object.freeze(['today_appointments', 'new_requests', 'active_cases', 'messages', 'alerts', 'resource_centre']);
export const MAX_SHORTCUTS = 8;
export const MAX_TOOLS = 10;
export const MAX_SAVED_VIEWS = 20;

/** screens a saved view may point at, and the filter keys each one accepts (codes only: no name, no free text) */
export const SAVED_VIEW_PARAMS = Object.freeze(/** @type {Record<string, readonly string[]>} */ ({
  cases: ['status', 'priority', 'scope'], agenda: ['view', 'status', 'scope'], referrals: ['status'], social_referrals: ['status'], selections: ['scope'], messages: ['scope'],
}));
const CODE_VALUE = /^[A-Za-z0-9_.-]{1,64}$/;
const VIEW_ID = /^[a-z0-9-]{1,40}$/;

/** @param {string[]} list @returns {string[]} */
const unique = (list) => [...new Set(list)];

/**
 * The functions that shape the workspace: confirmed, known to the library, and (if the library says so) backed by a verified authority.
 * @param {OccupationLibrary} library @param {MemberFunction[]} memberFunctions @param {Iterable<string>} authorities
 * @returns {{ active: LibraryFunction[], report: Array<{ code: string, state: 'ACTIVE' | 'NOT_CONFIRMED' | 'AUTHORITY_NOT_VERIFIED' | 'UNKNOWN_CODE' | 'RESPONSIBILITY' }> }}
 */
export function activeFunctions(library, memberFunctions, authorities = []) {
  const held = new Set(authorities);
  const byCode = new Map(library.functions.map((f) => [f.code, f]));
  const ordered = [...memberFunctions].sort((a, b) => Number(Boolean(b.isPrimary)) - Number(Boolean(a.isPrimary)));
  /** @type {LibraryFunction[]} */
  const active = [];
  /** @type {Array<{ code: string, state: any }>} */
  const report = [];
  for (const m of ordered) {
    if (m.code.startsWith('resp.')) { report.push({ code: m.code, state: 'RESPONSIBILITY' }); continue; }
    const f = byCode.get(m.code);
    if (!f) report.push({ code: m.code, state: 'UNKNOWN_CODE' });
    else if (!m.confirmed) report.push({ code: m.code, state: 'NOT_CONFIRMED' });
    else if (f.authorityRequired && !held.has(f.authorityRequired)) report.push({ code: m.code, state: 'AUTHORITY_NOT_VERIFIED' });
    else { active.push(f); report.push({ code: m.code, state: 'ACTIVE' }); }
  }
  return { active, report };
}

/**
 * Compose the workspace.
 * @param {{ library: OccupationLibrary, functions?: MemberFunction[], permissions: Permissions, modules: Record<string, boolean> | null, template?: OrgTemplate | null,
 *   authorities?: Iterable<string>, layout?: Layout | null }} input
 */
export function composeWorkspace({ library, functions = [], permissions, modules, template = null, authorities = [], layout = null }) {
  const ok = (/** @type {Record<string, { requires: any }>} */ catalogue, /** @type {string} */ id) => Boolean(catalogue[id]) && authorised(catalogue[id].requires, permissions, modules);
  const { active, report } = activeFunctions(library, functions, authorities);
  const templateUsable = Boolean(template && (!template.authorityRequired || new Set(authorities).has(template.authorityRequired)));
  const pick = (/** @type {keyof WorkspaceDefaults} */ k) => unique(active.flatMap((f) => f.workspace[k] || []));

  // navigation: every authorised entry, in the catalogue's order; « primary » = useful for a function (or everything when no function is confirmed yet)
  const navIds = Object.keys(NAVIGATION_ITEMS).filter((id) => ok(NAVIGATION_ITEMS, id));
  const fromFunctions = new Set(pick('navigation'));
  const fallback = active.length === 0;
  const navigation = navIds.map((id) => ({ id, to: NAVIGATION_ITEMS[id].to, primary: fallback || ALWAYS_PRIMARY.includes(id) || fromFunctions.has(id) }));

  const availableWidgets = Object.keys(WIDGET_ITEMS).filter((id) => ok(WIDGET_ITEMS, id));
  const defaultWidgets = unique([...(templateUsable ? template?.dashboard || [] : []), ...pick('widgets'), ...(fallback && !templateUsable ? GENERIC_DASHBOARD : [])])
    .filter((id) => ok(WIDGET_ITEMS, id));
  const dashboard = applyLayout(defaultWidgets.length ? defaultWidgets : GENERIC_DASHBOARD.filter((id) => ok(WIDGET_ITEMS, id)), availableWidgets, layout);

  const shortcuts = pick('shortcuts').filter((id) => ok(SHORTCUT_ITEMS, id)).slice(0, MAX_SHORTCUTS).map((id) => ({ id, to: SHORTCUT_ITEMS[id].to }));
  const tools = unique([...pick('tools'), 'directory', 'rights_tools']).filter((id) => ok(TOOL_ITEMS, id)).slice(0, MAX_TOOLS).map((id) => ({ id, to: TOOL_ITEMS[id].to }));
  const templates = pick('templates').filter((id) => ok(TEMPLATE_ITEMS, id));
  const responsibilities = unique([...active.flatMap((f) => f.responsibilities), ...functions.filter((m) => m.confirmed && m.code.startsWith('resp.')).map((m) => m.code)]);

  return {
    libraryVersion: library.version,
    functions: report,
    responsibilities,
    navigation,
    availableWidgets,
    dashboard,
    shortcuts,
    tools,
    templates,
    sources: { confirmedFunctions: active.length, template: templateUsable ? template?.key || null : null, fallback },
  };
}

/**
 * The member's own order / hidden widgets applied over the composed defaults, limited to authorised widgets.
 * @param {string[]} defaults @param {string[]} available @param {Layout | null | undefined} layout
 * @returns {{ widgets: string[], hidden: string[] }}
 */
export function applyLayout(defaults, available, layout) {
  const can = new Set(available);
  const clean = sanitizeLayout(layout, available);
  const hidden = new Set(clean.hidden);
  const ordered = unique([...clean.widgets, ...defaults]).filter((id) => can.has(id) && !hidden.has(id));
  return { widgets: ordered, hidden: clean.hidden };
}

/**
 * A layout as stored: known authorised widget ids only, bounded. Anything else is dropped (never an error: an item that stops being authorised —
 * a module closed, a permission withdrawn — simply disappears from the member's dashboard).
 * @param {unknown} raw @param {string[]} available @returns {{ widgets: string[], hidden: string[] }}
 */
export function sanitizeLayout(raw, available) {
  const can = new Set(available);
  const r = /** @type {any} */ (raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {});
  const list = (/** @type {unknown} */ v) => (Array.isArray(v) ? unique(v.filter((x) => typeof x === 'string' && can.has(x))).slice(0, 40) : []);
  return { widgets: list(r.widgets), hidden: list(r.hidden) };
}

/**
 * Saved views (saved filters) as stored: an id, a short plain name, an authorised screen and allow-listed filter codes. Returns the clean list and the
 * reasons something was refused (the server answers 400 when `strict`).
 * @param {unknown} raw @param {string[]} authorisedScreens navigation ids the member may open
 * @returns {{ views: SavedView[], problems: string[] }}
 */
export function sanitizeSavedViews(raw, authorisedScreens) {
  const can = new Set(authorisedScreens);
  /** @type {SavedView[]} */
  const views = [];
  /** @type {string[]} */
  const problems = [];
  if (!Array.isArray(raw)) return { views, problems: raw === undefined || raw === null ? [] : ['VIEWS_NOT_A_LIST'] };
  if (raw.length > MAX_SAVED_VIEWS) problems.push('TOO_MANY_VIEWS');
  const seen = new Set();
  for (const v of raw.slice(0, MAX_SAVED_VIEWS)) {
    if (!v || typeof v !== 'object') { problems.push('VIEW_INVALID'); continue; }
    const id = typeof v.id === 'string' && VIEW_ID.test(v.id) ? v.id : null;
    const name = typeof v.name === 'string' ? v.name.replace(/\s+/g, ' ').trim() : '';
    const screen = typeof v.screen === 'string' ? v.screen : '';
    if (!id || seen.has(id)) { problems.push('VIEW_ID_INVALID'); continue; }
    // a short label, no markup, no e-mail address and no long number (a view name is not a place for a person's details)
    if (!name || name.length > 60 || /[<>@]/.test(name) || /\d{5,}/.test(name)) { problems.push('VIEW_NAME_INVALID'); continue; }
    if (!SAVED_VIEW_PARAMS[screen] || !can.has(screen)) { problems.push('VIEW_SCREEN_NOT_AUTHORISED'); continue; }
    /** @type {Record<string, string>} */
    const params = {};
    const p = v.params && typeof v.params === 'object' && !Array.isArray(v.params) ? v.params : {};
    let bad = false;
    for (const [k, val] of Object.entries(p)) {
      if (!SAVED_VIEW_PARAMS[screen].includes(k) || typeof val !== 'string' || !CODE_VALUE.test(val)) { bad = true; break; }
      params[k] = val;
    }
    if (bad) { problems.push('VIEW_FILTER_INVALID'); continue; }
    seen.add(id);
    views.push({ id, name, screen, params });
  }
  return { views, problems };
}

/** every item id of every kind, for the tests and the screens @returns {Record<string, string[]>} */
export function catalogueIds() {
  return Object.fromEntries(Object.entries(CATALOGUES).map(([k, v]) => [k, Object.keys(v)]));
}

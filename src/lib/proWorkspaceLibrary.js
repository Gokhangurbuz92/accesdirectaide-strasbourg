// @ts-check
/**
 * R11-P — schema validation of the two code-versioned libraries of the adaptive ADA Pro workspace (ADR R11-0066 « templates registry: code-versioned
 * JSON, not tables »):
 *   data/reference/pro-occupations.v1.json   occupational functions, responsibilities, families, hybrid presets (schema ada-pro-occupations/1)
 *   data/reference/pro-org-templates.v1.json organisation templates: units, service suggestions, recommended functions, default dashboard (ada-pro-org-templates/1)
 *
 * Pure: the caller passes the parsed documents (the server reads them from disk — api/lib/pro-workspace-library.js —, the unit gate from the repository).
 * The rules are the separation the owner asked for (addendum 02 §1): a function lists DEFAULT workspace items and never a permission, a role, a grant,
 * a capability or an access level; templates never grant anything either. Health functions are coordination only (no clinical tool exists in the
 * catalogue at all); MJPM functions and the MJPM template require a verified authority.
 */
import { CATALOGUES } from './proWorkspaceItems.js';

/** keys that would turn a library entry into an access rule — refused anywhere in either document */
export const FORBIDDEN_KEYS = /^(permissions?|roles?|grants?|access|accessLevel|capabilit(y|ies)|canManageSchedule|isAdmin|mfa|clinical(Tools?)?)$/i;
export const FUNCTION_CODE = /^[a-z][a-z0-9_.-]{1,63}$/;   // = ProUserFunction_code_check (0066)
export const LIBRARY_VERSION_FORMAT = /^[a-z0-9][a-z0-9_.-]{0,63}$/;   // = ProUserFunction_library_check (0066)
export const TEMPLATE_KEY = /^[a-z][a-z0-9_.-]{1,63}$/;   // = ProWorkspacePreference_template_check (0066)
export const UNIT_KINDS = Object.freeze(['ESTABLISHMENT', 'SITE', 'SERVICE', 'TEAM']);
export const AUTHORITIES = Object.freeze(['MJPM_VERIFIED']);
const MODES = ['IN_PERSON', 'VIDEO'];   // = api/lib/appointment-modes.js MODES

/** @param {unknown} node @param {string} where @param {string[]} errors */
function scanForbidden(node, where, errors) {
  if (Array.isArray(node)) { node.forEach((x, i) => scanForbidden(x, `${where}[${i}]`, errors)); return; }
  if (!node || typeof node !== 'object') return;
  for (const [k, v] of Object.entries(node)) {
    if (FORBIDDEN_KEYS.test(k) && !(k === 'clinicalTools' && v === false && where === 'rules')) errors.push(`${where}.${k}: an access key is not allowed in a library`);
    scanForbidden(v, `${where}.${k}`, errors);
  }
}

/**
 * @param {any} lib the parsed pro-occupations document @param {{ domains: Set<string> }} ref social-domains ids (domain ids)
 * @returns {string[]} errors (empty = valid)
 */
export function validateOccupationLibrary(lib, ref) {
  /** @type {string[]} */
  const errors = [];
  if (lib?.schema !== 'ada-pro-occupations/1') errors.push('schema');
  // nosemgrep: regex_dos -- constant linear-time regex (no nested unbounded quantifier) on bounded or trusted input
  if (typeof lib?.version !== 'string' || !LIBRARY_VERSION_FORMAT.test(lib.version)) errors.push('version format (ProUserFunction.libraryVersion CHECK)');
  if (lib?.rules?.noPermissions !== true) errors.push('rules.noPermissions must be true');
  scanForbidden({ ...lib, rules: undefined }, 'library', errors);
  const families = new Set((lib?.families || []).map((/** @type {any} */ f) => f.code));
  const resp = new Set();
  for (const r of lib?.responsibilities || []) {
    if (typeof r.code !== 'string' || !/^resp\.[a-z][a-z0-9_]{1,58}$/.test(r.code)) errors.push(`responsibility code ${r.code}`);
    if (resp.has(r.code)) errors.push(`duplicate responsibility ${r.code}`);
    if (typeof r.fr !== 'string' || !r.fr.trim()) errors.push(`responsibility ${r.code}: fr`);
    resp.add(r.code);
  }
  const codes = new Set();
  for (const f of lib?.functions || []) {
    const at = `function ${f?.code}`;
    if (typeof f.code !== 'string' || !FUNCTION_CODE.test(f.code) || f.code.startsWith('resp.')) errors.push(`${at}: code`);
    if (codes.has(f.code)) errors.push(`${at}: duplicate`);
    codes.add(f.code);
    if (!families.has(f.family)) errors.push(`${at}: family ${f.family}`);
    if (typeof f.fr !== 'string' || !f.fr.trim()) errors.push(`${at}: fr`);
    if (!Array.isArray(f.responsibilities) || !f.responsibilities.length || f.responsibilities.some((/** @type {string} */ r) => !resp.has(r))) errors.push(`${at}: responsibilities`);
    if (!Array.isArray(f.domains) || f.domains.some((/** @type {string} */ d) => !ref.domains.has(d))) errors.push(`${at}: domains must be social-domains ids`);
    if (f.authorityRequired !== undefined && !AUTHORITIES.includes(f.authorityRequired)) errors.push(`${at}: authorityRequired`);
    if (f.code.startsWith('juridique.') && f.authorityRequired !== 'MJPM_VERIFIED') errors.push(`${at}: an MJPM function needs authorityRequired MJPM_VERIFIED`);
    if (f.code.startsWith('sante.') && f.coordinationOnly !== true) errors.push(`${at}: a health function is coordination only`);
    const w = f.workspace || {};
    for (const [kind, catalogue] of Object.entries(CATALOGUES)) {
      const list = w[kind];
      if (!Array.isArray(list)) { errors.push(`${at}: workspace.${kind} must be a list`); continue; }
      for (const id of list) if (!Object.prototype.hasOwnProperty.call(catalogue, id)) errors.push(`${at}: workspace.${kind} unknown item ${id}`);
      if (new Set(list).size !== list.length) errors.push(`${at}: workspace.${kind} duplicates`);
    }
    const extra = Object.keys(w).filter((k) => !Object.prototype.hasOwnProperty.call(CATALOGUES, k));
    if (extra.length) errors.push(`${at}: workspace has unknown keys ${extra.join(',')}`);
  }
  for (const h of lib?.hybrids || []) {
    if (!Array.isArray(h.functions) || h.functions.length < 2 || h.functions.some((/** @type {string} */ c) => !codes.has(c))) errors.push(`hybrid ${h.key}: functions`);
    if (typeof h.fr !== 'string' || !h.fr.trim()) errors.push(`hybrid ${h.key}: fr`);
  }
  return errors;
}

/**
 * @param {any} doc the parsed pro-org-templates document @param {{ library: any, subdomains: Set<string> }} ref subdomains as « domain/subdomain »
 * @returns {string[]} errors
 */
export function validateOrgTemplates(doc, ref) {
  /** @type {string[]} */
  const errors = [];
  if (doc?.schema !== 'ada-pro-org-templates/1') errors.push('schema');
  // nosemgrep: regex_dos -- constant linear-time regex (no nested unbounded quantifier) on bounded or trusted input
  if (typeof doc?.version !== 'string' || !/^[A-Za-z0-9_.-]{1,32}$/.test(doc.version)) errors.push('version format (ProWorkspacePreference.templateVersion)');
  scanForbidden(doc, 'templates', errors);
  const functions = new Set((ref.library?.functions || []).map((/** @type {any} */ f) => f.code));
  const unitLabels = doc?.unitLabels || {};
  const serviceLabels = doc?.serviceLabels || {};
  const keys = new Set();
  for (const t of doc?.templates || []) {
    const at = `template ${t?.key}`;
    if (typeof t.key !== 'string' || !TEMPLATE_KEY.test(t.key)) errors.push(`${at}: key`);
    if (keys.has(t.key)) errors.push(`${at}: duplicate`);
    keys.add(t.key);
    if (typeof t.fr !== 'string' || !t.fr.trim() || typeof t.description !== 'string' || !t.description.trim()) errors.push(`${at}: fr / description`);
    if (t.authorityRequired !== undefined && !AUTHORITIES.includes(t.authorityRequired)) errors.push(`${at}: authorityRequired`);
    const refs = new Map();
    for (const u of t.units || []) {
      if (refs.has(u.ref)) errors.push(`${at}: unit ref ${u.ref} duplicate`);
      if (!UNIT_KINDS.includes(u.kind)) errors.push(`${at}: unit ${u.ref} kind`);
      if (!Object.prototype.hasOwnProperty.call(unitLabels, u.label)) errors.push(`${at}: unit ${u.ref} label ${u.label}`);
      if (u.parent !== undefined && !refs.has(u.parent)) errors.push(`${at}: unit ${u.ref} parent must be declared before it`);
      refs.set(u.ref, u);
    }
    if (!(t.units || []).length || (t.units || []).filter((/** @type {any} */ u) => !u.parent).length !== 1) errors.push(`${at}: exactly one root unit`);
    for (const s of t.services || []) {
      if (!Object.prototype.hasOwnProperty.call(serviceLabels, s.label)) errors.push(`${at}: service label ${s.label}`);
      if (!Array.isArray(s.domains) || !s.domains.length || s.domains.some((/** @type {string} */ d) => !ref.subdomains.has(d))) errors.push(`${at}: service ${s.label} domains must be catalogue subdomains`);
      if (!Array.isArray(s.functions) || !s.functions.length || s.functions.some((/** @type {string} */ c) => !functions.has(c))) errors.push(`${at}: service ${s.label} functions`);
      if (!Number.isInteger(s.durationMinutes) || s.durationMinutes < 10 || s.durationMinutes > 240) errors.push(`${at}: service ${s.label} duration`);
      if (!Array.isArray(s.modes) || !s.modes.length || s.modes.some((/** @type {string} */ m) => !MODES.includes(m))) errors.push(`${at}: service ${s.label} modes`);
    }
    if (new Set((t.services || []).map((/** @type {any} */ s) => s.label)).size !== (t.services || []).length) errors.push(`${at}: duplicate service`);
    if (!Array.isArray(t.functions) || !t.functions.length || t.functions.some((/** @type {string} */ c) => !functions.has(c))) errors.push(`${at}: recommended functions`);
    if (!Array.isArray(t.dashboard) || t.dashboard.some((/** @type {string} */ w) => !Object.prototype.hasOwnProperty.call(CATALOGUES.widgets, w))) errors.push(`${at}: dashboard widgets`);
    for (const s of t.services || []) for (const c of s.functions || []) if (!t.functions.includes(c)) errors.push(`${at}: service ${s.label} suggests ${c}, not in the recommended functions`);
  }
  return errors;
}

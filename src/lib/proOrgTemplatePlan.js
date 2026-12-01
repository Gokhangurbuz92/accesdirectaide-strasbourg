// @ts-check
/**
 * R11-P (addendum 02 §1 and §5, directive 03 §11 and §14) — the PURE plan of an organisation template against what a structure already has, and the
 * measurement of the setup effort a template asks for.
 *
 * planTemplate() is NON-DESTRUCTIVE by construction: it can only CREATE what is missing — units, and service DRAFTS that are inactive (never bookable
 * until the structure activates them) — and KEEP everything else. It never renames, moves, deactivates or deletes a unit, never changes an existing
 * service, never assigns a function, never grants an access. The same plan is shown as the preview and executed by the apply (api/_services/pro-org.js),
 * which refuses a stale preview (`hash`). Applying the same template twice creates nothing the second time (idempotent: units match by kind + name +
 * parent, services by name).
 */

/** @typedef {{ ref: string, kind: string, label: string, parent?: string }} TemplateUnit */
/** @typedef {{ label: string, domains: string[], functions: string[], durationMinutes: number, modes: string[] }} TemplateService */
/** @typedef {{ key: string, fr: string, description: string, units: TemplateUnit[], services: TemplateService[], functions: string[], dashboard: string[], authorityRequired?: string }} OrgTemplate */
/** @typedef {{ version: string, unitLabels: Record<string, string>, serviceLabels: Record<string, string>, templates: OrgTemplate[] }} TemplatesDoc */
/** @typedef {{ id: string, parentId: string | null, kind: string, name: string, isActive: boolean }} ExistingUnit */
/** @typedef {{ id: string, name: string, isActive: boolean }} ExistingService */

/** @param {string} s */
export const normName = (s) => String(s || '').normalize('NFC').replace(/\s+/g, ' ').trim().toLocaleLowerCase('fr');

/** a short stable fingerprint (FNV-1a 32 bits, hex) — enough to detect a preview that no longer matches; not a security token @param {string} s */
export function fingerprint(s) {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i += 1) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; }
  return h.toString(16).padStart(8, '0');
}

/**
 * @param {{ doc: TemplatesDoc, key: string, existing: { units: ExistingUnit[], services: ExistingService[], orgTemplate?: { key: string, version: string } | null },
 *   selection?: { units?: string[] | null, services?: string[] | null }, authorities?: Iterable<string> }} input
 *   selection: the unit refs / service labels the administrator kept ticked (null = all suggested). A unit whose parent is not kept is not created.
 */
export function planTemplate({ doc, key, existing, selection = {}, authorities = [] }) {
  const template = doc.templates.find((t) => t.key === key);
  if (!template) return { ok: /** @type {const} */ (false), code: 'TEMPLATE_UNKNOWN' };
  const authorityMissing = Boolean(template.authorityRequired && !new Set(authorities).has(template.authorityRequired));
  const keepUnits = selection.units ? new Set(selection.units) : null;
  const keepServices = selection.services ? new Set(selection.services) : null;
  /** @type {Map<string, { id: string | null, action: 'CREATE' | 'KEEP' | 'SKIPPED' }>} */
  const resolved = new Map();
  const units = template.units.map((u) => {
    const name = doc.unitLabels[u.label] || u.label;
    const parent = u.parent ? resolved.get(u.parent) : null;
    const parentId = parent ? parent.id : null;
    const selected = !keepUnits || keepUnits.has(u.ref);
    // a unit under a parent that will not exist is skipped (never attached elsewhere silently)
    if (!selected || (u.parent && (!parent || parent.action === 'SKIPPED'))) {
      resolved.set(u.ref, { id: null, action: 'SKIPPED' });
      return { ref: u.ref, kind: u.kind, label: u.label, name, parentRef: u.parent || null, action: /** @type {const} */ ('SKIPPED'), existingId: null };
    }
    // match an ACTIVE or inactive unit of the same kind, name and parent (a parent created by this plan has no id yet: its children are new too)
    const match = parent && parent.action === 'CREATE' ? null
      : existing.units.find((x) => x.kind === u.kind && normName(x.name) === normName(name) && (x.parentId || null) === (parentId || null)) || null;
    const action = match ? /** @type {const} */ ('KEEP') : /** @type {const} */ ('CREATE');
    resolved.set(u.ref, { id: match ? match.id : null, action });
    return { ref: u.ref, kind: u.kind, label: u.label, name, parentRef: u.parent || null, action, existingId: match ? match.id : null };
  });
  const services = template.services.map((s) => {
    const name = doc.serviceLabels[s.label] || s.label;
    const match = existing.services.find((x) => normName(x.name) === normName(name)) || null;
    const selected = !keepServices || keepServices.has(s.label);
    const action = !selected ? /** @type {const} */ ('SKIPPED') : match ? /** @type {const} */ ('KEEP') : /** @type {const} */ ('CREATE_INACTIVE');
    return { label: s.label, name, domains: s.domains, functions: s.functions, durationMinutes: s.durationMinutes, modes: s.modes, action, existingId: match ? match.id : null };
  });
  const prev = existing.orgTemplate || null;
  const templateChoice = { from: prev, to: { key: template.key, version: doc.version },
    action: !prev ? 'SET' : prev.key === template.key && prev.version === doc.version ? 'KEEP' : 'RECORD' };
  const creates = [...units.filter((u) => u.action === 'CREATE').map((u) => `u:${u.ref}:${u.kind}:${normName(u.name)}:${u.parentRef || ''}`),
    ...services.filter((s) => s.action === 'CREATE_INACTIVE').map((s) => `s:${s.label}`)];
  return {
    ok: /** @type {const} */ (true),
    templateKey: template.key,
    templateVersion: doc.version,
    authorityRequired: template.authorityRequired || null,
    authorityMissing,
    units,
    services,
    kept: { units: existing.units.length, services: existing.services.length },
    counts: { unitsToCreate: units.filter((u) => u.action === 'CREATE').length, servicesToCreate: services.filter((s) => s.action === 'CREATE_INACTIVE').length },
    functionsRecommended: template.functions,
    dashboard: template.dashboard,
    templateChoice,
    hash: fingerprint(`${template.key}|${doc.version}|${creates.join('|')}|${existing.units.map((u) => u.id).sort().join(',')}|${existing.services.map((s) => s.id).sort().join(',')}`),
  };
}

/**
 * D3 §14 « measure setup complexity »: the steps and the fields an administrator must actually fill to set up a structure from a template, against
 * the fields the template fills for them. A field counted as REQUIRED is one the wizard cannot proceed without; OPTIONAL ones may be left as suggested.
 * @param {OrgTemplate} template @param {{ members?: number }} [team] members to configure (functions are assigned in bulk: one choice per function group)
 */
export function measureSetupComplexity(template, { members = 1 } = {}) {
  const groups = Math.max(1, Math.min(members, template.functions.length));
  const steps = [
    { step: 'choose_template', required: 1, optional: 0 },
    { step: 'review_preview', required: 0, optional: template.units.length + template.services.length },   // untick a unit or a service
    { step: 'confirm_apply', required: 1, optional: 0 },   // the explicit confirmation
    { step: 'assign_functions', required: groups, optional: 0 },   // one bulk choice per group of members doing the same job
    { step: 'confirm_functions', required: 1, optional: 0 },   // one bulk confirmation (allocation reads only confirmed functions)
    { step: 'readiness', required: 0, optional: 0 },
  ];
  const required = steps.reduce((n, s) => n + s.required, 0);
  const optional = steps.reduce((n, s) => n + s.optional, 0);
  // what the template fills: unit kind + name + parent; service name, duration, modalities, taxonomy, suggested functions
  const autoFilled = template.units.length * 3 + template.services.length * 5;
  return { template: template.key, steps: steps.length, requiredFields: required, optionalFields: optional, autoFilledFields: autoFilled,
    withoutTemplate: autoFilled + required, saved: autoFilled, detail: steps };
}

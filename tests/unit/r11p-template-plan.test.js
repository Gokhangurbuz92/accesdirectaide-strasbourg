/**
 * R11-P — the non-destructive template plan (src/lib/proOrgTemplatePlan.js) and the setup-complexity measurement of directive 03 §14.
 */
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { fingerprint, measureSetupComplexity, planTemplate } from '../../src/lib/proOrgTemplatePlan.js';

const doc = JSON.parse(fs.readFileSync(path.join(process.cwd(), 'data/reference/pro-org-templates.v1.json'), 'utf8'));
const empty = { units: [], services: [], orgTemplate: null };

/** what the apply would leave behind (simulated): every CREATE becomes an existing row */
function applied(plan, existing) {
  const ids = new Map();
  const units = [...existing.units];
  for (const u of plan.units) {
    if (u.existingId) ids.set(u.ref, u.existingId);
    if (u.action !== 'CREATE') continue;
    const id = `u-${u.ref}`; ids.set(u.ref, id);
    units.push({ id, parentId: u.parentRef ? ids.get(u.parentRef) : null, kind: u.kind, name: u.name, isActive: true });
  }
  const services = [...existing.services, ...plan.services.filter((s) => s.action === 'CREATE_INACTIVE').map((s) => ({ id: `s-${s.label}`, name: s.name, isActive: false }))];
  return { units, services, orgTemplate: { key: plan.templateKey, version: plan.templateVersion } };
}

describe('R11-P template plan', () => {
  it('on an empty structure: creates every unit and every service as an INACTIVE draft, and grants nothing', () => {
    const plan = planTemplate({ doc, key: 'ccas', existing: empty });
    expect(plan.ok).toBe(true);
    expect(plan.units.every((u) => u.action === 'CREATE')).toBe(true);
    expect(plan.services.every((s) => s.action === 'CREATE_INACTIVE')).toBe(true);
    expect(plan.templateChoice.action).toBe('SET');
    expect(JSON.stringify(plan)).not.toMatch(/"(permissions?|grants?|access)"/);
  });

  it('is NON-DESTRUCTIVE: existing units and services are kept as they are (matched by kind + name + parent / by name), never changed', () => {
    const existing = { units: [{ id: 'own-dir', parentId: null, kind: 'ESTABLISHMENT', name: '  direction ', isActive: false }, { id: 'own-x', parentId: null, kind: 'TEAM', name: 'Équipe à nous', isActive: true }],
      services: [{ id: 'own-s', name: 'Conseil budgétaire', isActive: true }], orgTemplate: null };
    const plan = planTemplate({ doc, key: 'ccas', existing });
    expect(plan.units.find((u) => u.ref === 'dir')).toMatchObject({ action: 'KEEP', existingId: 'own-dir' });
    expect(plan.units.filter((u) => u.parentRef === 'dir').every((u) => u.action === 'CREATE')).toBe(true);
    expect(plan.services.find((s) => s.label === 'budget')).toMatchObject({ action: 'KEEP', existingId: 'own-s' });
    expect(plan.kept).toEqual({ units: 2, services: 1 });
    // the plan has no UPDATE / DELETE action at all
    expect(new Set([...plan.units.map((u) => u.action), ...plan.services.map((s) => s.action)])).toEqual(new Set(['KEEP', 'CREATE', 'CREATE_INACTIVE']));
  });

  it('re-applying the same template is idempotent: nothing to create, the choice is kept, the hash changes only with the structure', () => {
    for (const t of doc.templates) {
      const first = planTemplate({ doc, key: t.key, existing: empty });
      const after = applied(first, empty);
      const second = planTemplate({ doc, key: t.key, existing: after });
      expect(second.counts, t.key).toEqual({ unitsToCreate: 0, servicesToCreate: 0 });
      expect(second.templateChoice.action).toBe('KEEP');
      expect(second.hash).not.toBe(first.hash);
      expect(planTemplate({ doc, key: t.key, existing: after }).hash).toBe(second.hash);
    }
  });

  it('a selection keeps only ticked units and services; a unit under an unticked parent is skipped (never re-attached elsewhere)', () => {
    const plan = planTemplate({ doc, key: 'mecs', existing: empty, selection: { units: ['edu', 'psy'], services: ['projet_personnalise'] } });
    expect(plan.units.every((u) => u.action === 'SKIPPED')).toBe(true);   // the root « dir » is not ticked
    const plan2 = planTemplate({ doc, key: 'mecs', existing: empty, selection: { units: ['dir', 'edu'], services: [] } });
    expect(plan2.units.filter((u) => u.action === 'CREATE').map((u) => u.ref)).toEqual(['dir', 'edu']);
    expect(plan2.services.every((s) => s.action === 'SKIPPED')).toBe(true);
  });

  it('the MJPM template reports the missing verified authority; an unknown key is refused', () => {
    expect(planTemplate({ doc, key: 'mjpm_service', existing: empty }).authorityMissing).toBe(true);
    expect(planTemplate({ doc, key: 'mjpm_service', existing: empty, authorities: ['MJPM_VERIFIED'] }).authorityMissing).toBe(false);
    expect(planTemplate({ doc, key: 'nope', existing: empty })).toEqual({ ok: false, code: 'TEMPLATE_UNKNOWN' });
    expect(fingerprint('a')).toMatch(/^[0-9a-f]{8}$/);
  });
});

describe('R11-P setup complexity (directive 03 §14) — fields actually required per template', () => {
  const rows = doc.templates.map((t) => ({ key: t.key, one: measureSetupComplexity(t, { members: 1 }), team: measureSetupComplexity(t, { members: 12 }) }));

  it('every template: at most 6 steps; with one member ≤ 4 required fields; with 12 members ≤ 3 + the template\'s function groups', () => {
    for (const r of rows) {
      expect(r.one.steps, r.key).toBeLessThanOrEqual(6);
      expect(r.one.requiredFields, r.key).toBeLessThanOrEqual(4);
      const t = doc.templates.find((x) => x.key === r.key);
      expect(r.team.requiredFields, r.key).toBeLessThanOrEqual(3 + t.functions.length);
    }
  });

  it('every template fills more fields than it asks for (the template removes the manual work)', () => {
    for (const r of rows) expect(r.one.autoFilledFields, r.key).toBeGreaterThan(r.one.requiredFields * 2);
  });

  it('records the measurement table (stable): template → required (1 member / 12 members) / auto-filled', () => {
    const table = Object.fromEntries(rows.map((r) => [r.key, [r.one.requiredFields, r.team.requiredFields, r.one.autoFilledFields]]));
    expect(table).toEqual({
      ccas: [4, 10, 37], mecs: [4, 10, 30], chrs: [4, 11, 30], ehpad: [4, 10, 27], esat: [4, 11, 22], savs: [4, 9, 19], samsah: [4, 10, 22], sessad: [4, 9, 19],
      mission_locale: [4, 9, 27], mdph_support: [4, 7, 16], france_services: [4, 7, 19], association: [4, 8, 22], mjpm_service: [4, 8, 19], insertion_emploi: [4, 9, 24],
      multidisciplinaire: [4, 11, 27],
    });
  });
});

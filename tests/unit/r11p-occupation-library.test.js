/**
 * R11-P — the code-versioned occupational library and organisation templates (data/reference/pro-occupations.v1.json, pro-org-templates.v1.json):
 * schema, the separation function ≠ responsibility ≠ permission (no access key anywhere), the approved scope covered, MJPM behind a verified authority,
 * health functions coordination only, taxonomy references valid, versions matching the 0066 CHECK constraints.
 */
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { FORBIDDEN_KEYS, LIBRARY_VERSION_FORMAT, TEMPLATE_KEY, validateOccupationLibrary, validateOrgTemplates } from '../../src/lib/proWorkspaceLibrary.js';
import { CATALOGUES, TOOL_ITEMS } from '../../src/lib/proWorkspaceItems.js';

const read = (f) => JSON.parse(fs.readFileSync(path.join(process.cwd(), 'data/reference', f), 'utf8'));
const lib = read('pro-occupations.v1.json');
const doc = read('pro-org-templates.v1.json');
const social = read('social-domains.v1.json');
const domains = new Set(social.domains.map((d) => d.id));
const subdomains = new Set(social.domains.flatMap((d) => d.subdomains.map((s) => `${d.id}/${s.id}`)));

describe('R11-P occupational library', () => {
  it('is valid against its schema (codes, families, responsibilities, workspace items, taxonomy domains)', () => {
    expect(validateOccupationLibrary(lib, { domains })).toEqual([]);
    expect(LIBRARY_VERSION_FORMAT.test(lib.version)).toBe(true);   // = ProUserFunction.libraryVersion CHECK
  });

  it('covers the approved social and medico-social scope (addendum 02 §1)', () => {
    const codes = new Set(lib.functions.map((f) => f.code));
    for (const c of ['social.assistant_service_social', 'social.cesf', 'educ.educateur_specialise', 'educ.moniteur_educateur', 'insertion.conseiller_emploi', 'insertion.cip',
      'coordination.coordinateur_parcours', 'accueil.charge_accueil', 'accueil.agent_administratif', 'accueil.secretaire_medico_social', 'psy.psychologue', 'sante.infirmier_coordination',
      'juridique.mjpm', 'encadrement.chef_service', 'encadrement.directeur', 'benevolat.benevole', 'social.mediateur', 'social.conseiller_france_services', 'social.referent_rsa',
      'benevolat.interprete', 'insertion.conseiller_mission_locale']) expect(codes.has(c), c).toBe(true);
    expect(lib.functions.length).toBeGreaterThanOrEqual(30);
    expect(lib.responsibilities.length).toBeGreaterThanOrEqual(20);
    expect(lib.hybrids.length).toBeGreaterThanOrEqual(4);
  });

  it('holds NO permission: no access key anywhere, and the validator refuses one', () => {
    const json = JSON.stringify({ ...lib, rules: undefined });
    for (const k of ['"permissions"', '"permission"', '"roles"', '"grants"', '"access"', '"capabilities"', '"canManageSchedule"']) expect(json.includes(k), k).toBe(false);
    const bad = structuredClone(lib);
    bad.functions[0].permissions = ['cases.read'];
    expect(validateOccupationLibrary(bad, { domains }).some((e) => e.includes('access key'))).toBe(true);
    const bad2 = structuredClone(lib);
    bad2.functions[3].workspace.access = 'ALL';
    expect(validateOccupationLibrary(bad2, { domains }).length).toBeGreaterThan(0);
    expect(FORBIDDEN_KEYS.test('grants')).toBe(true);
  });

  it('keeps functions, responsibilities and families as separate code namespaces', () => {
    const fn = lib.functions.map((f) => f.code);
    const rs = lib.responsibilities.map((r) => r.code);
    expect(fn.some((c) => c.startsWith('resp.'))).toBe(false);
    expect(rs.every((c) => c.startsWith('resp.'))).toBe(true);
    expect(new Set([...fn, ...rs]).size).toBe(fn.length + rs.length);
  });

  it('MJPM functions require a verified authority; health and psychology are coordination only; no clinical tool exists', () => {
    for (const f of lib.functions.filter((x) => x.code.startsWith('juridique.'))) expect(f.authorityRequired).toBe('MJPM_VERIFIED');
    for (const f of lib.functions.filter((x) => x.code.startsWith('sante.'))) expect(f.coordinationOnly).toBe(true);
    expect(Object.keys(TOOL_ITEMS).some((t) => /clinic|care|soin|prescri|medic/i.test(t))).toBe(false);
    const bad = structuredClone(lib);
    delete bad.functions.find((x) => x.code === 'juridique.mjpm').authorityRequired;
    expect(validateOccupationLibrary(bad, { domains }).some((e) => e.includes('MJPM'))).toBe(true);
  });

  it('every default item of every function exists in the item catalogue', () => {
    for (const f of lib.functions) for (const [kind, cat] of Object.entries(CATALOGUES)) for (const id of f.workspace[kind]) expect(cat[id], `${f.code} ${kind} ${id}`).toBeTruthy();
    const bad = structuredClone(lib);
    bad.functions[0].workspace.widgets.push('everything');
    expect(validateOccupationLibrary(bad, { domains }).some((e) => e.includes('unknown item'))).toBe(true);
  });
});

describe('R11-P organisation templates', () => {
  it('are valid: units tree, services mapped to catalogue subdomains, recommended functions from the library, dashboards from the catalogue', () => {
    expect(validateOrgTemplates(doc, { library: lib, subdomains })).toEqual([]);
  });

  it('cover the 15 organisation kinds of directive 03 §11', () => {
    expect(doc.templates.map((t) => t.key).sort()).toEqual(['association', 'ccas', 'chrs', 'ehpad', 'esat', 'france_services', 'insertion_emploi', 'mdph_support', 'mecs', 'mission_locale',
      'mjpm_service', 'multidisciplinaire', 'samsah', 'savs', 'sessad'].sort());
    for (const t of doc.templates) expect(TEMPLATE_KEY.test(t.key)).toBe(true);
  });

  it('never grant access and never impersonate an authority: no access key; MJPM behind a verified authority; MDPH support says it is not the MDPH', () => {
    const json = JSON.stringify(doc);
    for (const k of ['"permissions"', '"roles"', '"grants"', '"access"']) expect(json.includes(k), k).toBe(false);
    expect(doc.templates.find((t) => t.key === 'mjpm_service').authorityRequired).toBe('MJPM_VERIFIED');
    expect(doc.templates.find((t) => t.key === 'mdph_support').description).toMatch(/ne représente pas la MDPH/);
    const bad = structuredClone(doc);
    bad.templates[0].units.push({ ref: 'x', kind: 'TEAM', label: 'accueil', parent: 'dir', grants: ['ALL'] });
    expect(validateOrgTemplates(bad, { library: lib, subdomains }).some((e) => e.includes('access key'))).toBe(true);
  });

  it('refuses an unknown subdomain, an unknown function and a unit whose parent is declared later', () => {
    const bad = structuredClone(doc);
    bad.templates[0].services[0].domains = ['precarite/does-not-exist'];
    bad.templates[1].functions.push('social.unknown');
    bad.templates[2].units.unshift({ ref: 'z', kind: 'TEAM', label: 'accueil', parent: 'dir' });
    const errors = validateOrgTemplates(bad, { library: lib, subdomains });
    expect(errors.some((e) => e.includes('subdomains'))).toBe(true);
    expect(errors.some((e) => e.includes('recommended functions'))).toBe(true);
    expect(errors.some((e) => e.includes('parent must be declared'))).toBe(true);
  });
});

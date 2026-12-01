/**
 * R11-E2 (CC:OPP-04/05, GPT:O007) — versioned rule provenance (Catala-style law → rule trace) kept in step with the D11 register, OWNER_VALIDATED never
 * shown as EXPERT_VALIDATED, legal references only as quoted by the register; OpenFisca regression examples bound to the pinned engine version.
 */
import fs from 'node:fs';
import { describe, expect, it } from 'vitest';
import { buildProvenance, provenanceViolations, legalRefsIn, ruleVersion, jurisdictionOf } from '../../api/lib/rulesProvenance.js';
import { compareRegression, REGRESSION_SCHEMA } from '../../scripts/openfisca-verify.mjs';

const read = (p) => fs.readFileSync(new URL(`../../${p}`, import.meta.url), 'utf8');
const register = JSON.parse(read('data/rules/rights-rules.v1.json'));
const sidecarText = read('data/rules/rights-rules-provenance.v1.json');
const sidecar = JSON.parse(sidecarText);

describe('R11-E2 rules provenance', () => {
  it('the committed sidecar is exactly what the register gives (a register edit without `node scripts/rules-provenance.mjs` fails here)', () => {
    expect(sidecarText).toBe(`${JSON.stringify(buildProvenance(register), null, 1)}\n`);
    expect(provenanceViolations(register, sidecar)).toEqual([]);
  });

  it('every right is versioned, has a jurisdiction, dated sources and a trace per condition; none is expert-validated', () => {
    expect(sidecar.rights.map((r) => r.id)).toEqual(register.rights.map((r) => r.id));
    for (const r of sidecar.rights) {
      expect(r.ruleVersion).toMatch(/^sha256:[0-9a-f]{16}$/);
      expect(['NATIONAL', 'LOCAL']).toContain(r.jurisdiction.level);
      expect(r.jurisdiction.alsaceMoselleException).toBe('NOT_ESTABLISHED');
      expect(r.trace.length).toBe(register.rights.find((x) => x.id === r.id).conditions.length);
      for (const t of r.trace) { expect(t.reading).toBe('ENGINEERING_READING'); expect(t.sourceFiche).toBeTruthy(); }
      expect(r.expertValidated).toBe(false);
      expect(r.review.kind).toBe('OWNER');   // all eight rules are OWNER_VALIDATED today: never EXPERT
    }
    expect(sidecar.rights.find((r) => r.id === 'faj-strasbourg').jurisdiction).toMatchObject({ level: 'LOCAL', territory: 'Eurométropole de Strasbourg' });
    expect(sidecar.rights.find((r) => r.id === 'rsa').contradictions[0]).toMatchObject({ fact: 'activity_young', status: 'ABSTAIN_UNTIL_EXPERT' });
  });

  it('an OWNER_VALIDATED rule passed off as expert, a stale version or an invented article are violations', () => {
    const bad = JSON.parse(sidecarText);
    bad.rights[0].expertValidated = true; bad.rights[0].review = { kind: 'EXPERT' };
    bad.rights[1].ruleVersion = 'sha256:0000000000000000';
    const t = bad.rights[0].trace.find((x) => x.legalRefs.length); t.legalRefs = [...t.legalRefs, 'CASF L999-9'];
    const v = provenanceViolations(register, bad);
    expect(v.some((x) => x.includes('expertValidated without EXPERT_VALIDATED'))).toBe(true);
    expect(v.some((x) => x.includes('OWNER_VALIDATED shown as expert'))).toBe(true);
    expect(v.some((x) => x.includes('stale ruleVersion'))).toBe(true);
    expect(v.some((x) => x.includes('CASF L999-9 not quoted'))).toBe(true);
  });

  it('legal references are read as the register writes them; the version changes with any edit', () => {
    expect(legalRefsIn('CASF L262-4 1° : « plus de vingt-cinq ans » ; CSS L512-2 et Code du travail L5422-1')).toEqual(['CASF L262-4 1°', 'CSS L512-2', 'Code du travail L5422-1']);
    const rsa = register.rights.find((r) => r.id === 'rsa');
    expect(ruleVersion(rsa)).not.toBe(ruleVersion({ ...rsa, label: `${rsa.label} ` }));
    expect(jurisdictionOf({ sources: [{ url: 'https://www.service-public.gouv.fr/x' }] }).level).toBe('NATIONAL');
  });
});

describe('R11-E2 OpenFisca regression examples per pinned version', () => {
  const fx = JSON.parse(read('tests/fixtures/openfisca-regression.v1.json'));
  it('the fixture pins the SAME versions as the Dockerfile, the local script and the variables fixture', () => {
    expect(fx.schema).toBe(REGRESSION_SCHEMA);
    expect(read('infrastructure/openfisca/Dockerfile')).toContain(`openfisca-core[web-api]==${fx.pins.core}" "openfisca-france==${fx.pins.france}"`);
    const sh = read('scripts/openfisca-local.sh');
    expect(sh).toContain(`OPENFISCA_FRANCE_PIN="${fx.pins.france}"`); expect(sh).toContain(`OPENFISCA_CORE_PIN="${fx.pins.core}"`);
    expect(JSON.parse(read('tests/fixtures/openfisca-france-176-variables.json')).engine).toContain(`OpenFisca-France ${fx.pins.france} / OpenFisca-Core ${fx.pins.core}`);
  });
  it('not recorded is said, a different engine never compares, and a recorded difference is reported', () => {
    expect(compareRegression(fx, { health: { version: fx.pins.france } })).toEqual(fx.recording ? expect.any(Array) : ['NOT_RECORDED']);
    const rec = { ...fx, recording: { situations: [{ id: 's', statuses: { rsa: 'INSUFFICIENT_INFORMATION' }, ordersOfMagnitude: { rsa: null } }] } };
    expect(compareRegression(rec, { health: { version: '177.0.0' }, situations: [] })[0]).toMatch(/^VERSION_MISMATCH/);
    expect(compareRegression(rec, { health: { version: fx.pins.france }, situations: [{ id: 's', statuses: { rsa: 'INSUFFICIENT_INFORMATION' }, ordersOfMagnitude: { rsa: null } }] })).toEqual([]);
    expect(compareRegression(rec, { health: { version: fx.pins.france }, situations: [{ id: 's', statuses: { rsa: 'INDICATIVE_ESTIMATE' }, ordersOfMagnitude: { rsa: 600 } }] })).toHaveLength(2);
  });
});

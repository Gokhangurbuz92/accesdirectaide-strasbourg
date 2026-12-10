// R13 A01: FINESS category → ESSMS classification as data, fail closed (no reviewed row → never NOT_ESSMS)
import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import { FINESS_CATEGORY_CLASS, ESSMS_REVIEW, ESSMS_CLASSIFICATION_SOURCE, caseManagementStructureCategory } from '../../api/lib/essms-classification.js';
import { capabilityState } from '../../api/_utils/capabilities.js';

const codesOf = (cls) => Object.entries(FINESS_CATEGORY_CLASS).filter(([, r]) => r.cls === cls).map(([c]) => c);

describe('R13 A01 ESSMS classification data', () => {
  it('carries its sources and read date, and every row has a known class', () => {
    expect(ESSMS_CLASSIFICATION_SOURCE.readOn).toBe('2026-12-10');
    expect(ESSMS_CLASSIFICATION_SOURCE.casf).toContain('LEGIARTI000054137518');
    expect(ESSMS_CLASSIFICATION_SOURCE.status).toBe('AI_DRAFT_AWAITING_NAMED_REVIEWER');
    expect(Object.keys(FINESS_CATEGORY_CLASS).length).toBe(176);
    for (const r of Object.values(FINESS_CATEGORY_CLASS)) expect(['ESSMS', 'NOT_ESSMS', 'A_VERIFIER']).toContain(r.cls);
    expect(codesOf('ESSMS').length).toBe(71);
    expect(codesOf('NOT_ESSMS').length).toBe(97);
    expect(codesOf('A_VERIFIER').length).toBe(8);
  });

  it('no row is reviewed: nothing is NOT_ESSMS today, whatever the category', () => {
    expect(Object.keys(ESSMS_REVIEW)).toEqual([]);
    for (const code of Object.keys(FINESS_CATEGORY_CLASS)) expect(caseManagementStructureCategory({ type_finess: code }).structureCategory).not.toBe('NOT_ESSMS');
    expect(caseManagementStructureCategory({ type_finess: codesOf('NOT_ESSMS')[0] })).toEqual({ structureCategory: 'UNKNOWN', reason: 'NOT_REVIEWED' });
  });

  it('fails closed on A_VERIFIER, unknown category and no FINESS category', () => {
    expect(caseManagementStructureCategory({ type_finess: codesOf('A_VERIFIER')[0] }).reason).toBe('A_VERIFIER');
    expect(caseManagementStructureCategory({ type_finess: '99999' })).toEqual({ structureCategory: 'UNKNOWN', reason: 'CATEGORY_NOT_IN_TABLE' });
    expect(caseManagementStructureCategory({ type_finess: '' }).reason).toBe('NO_FINESS_CATEGORY');
    expect(caseManagementStructureCategory(null).reason).toBe('NO_FINESS_CATEGORY');
    expect(caseManagementStructureCategory({ type_finess: '__proto__' }).structureCategory).toBe('UNKNOWN');
  });

  it('a complete named review of a NOT_ESSMS row is the only way to NOT_ESSMS; a review cannot turn ESSMS or A_VERIFIER rows', () => {
    const notEssms = codesOf('NOT_ESSMS')[0];
    const ok = { [notEssms]: { cls: 'NOT_ESSMS', reviewedOn: '2027-01-15', reviewRef: 'D11-REVIEW-001' } };
    expect(caseManagementStructureCategory({ type_finess: notEssms }, ok).structureCategory).toBe('NOT_ESSMS');
    expect(caseManagementStructureCategory({ type_finess: notEssms }, { [notEssms]: { cls: 'NOT_ESSMS', reviewedOn: '', reviewRef: 'x' } }).structureCategory).toBe('UNKNOWN');
    const essms = codesOf('ESSMS')[0]; const av = codesOf('A_VERIFIER')[0];
    const forged = { [essms]: { cls: 'NOT_ESSMS', reviewedOn: '2027-01-15', reviewRef: 'r' }, [av]: { cls: 'NOT_ESSMS', reviewedOn: '2027-01-15', reviewRef: 'r' } };
    expect(caseManagementStructureCategory({ type_finess: essms }, forged).structureCategory).toBe('ESSMS');
    expect(caseManagementStructureCategory({ type_finess: av }, forged).structureCategory).toBe('UNKNOWN');
  });

  it('pro.case_management still requires HDS for every classified structure (closed by default)', () => {
    const env = { VERCEL_ENV: 'production' };
    for (const code of [codesOf('ESSMS')[0], codesOf('NOT_ESSMS')[0], codesOf('A_VERIFIER')[0]]) {
      const { structureCategory } = caseManagementStructureCategory({ type_finess: code });
      expect(capabilityState('pro.case_management', env, { structureCategory }).open).toBe(false);
    }
  });

  it('the table matches the A4 mapping file when the CONTROL tree is present', () => {
    const f = new URL('../../../../STRASBOURG_FULL_PRODUCT_PLAN/CONTROL/master/completion/R13_CLOSURE_2026-12-10/A4/FINESS_CATEGORY_MAPPING.csv', import.meta.url);
    if (!fs.existsSync(f)) return;
    const lines = fs.readFileSync(f, 'utf8').trim().split('\n').slice(1);
    expect(lines.length).toBe(Object.keys(FINESS_CATEGORY_CLASS).length);
  });
});

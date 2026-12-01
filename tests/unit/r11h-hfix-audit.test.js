/**
 * R11-H — regression contracts of the remaining independently resolvable audit findings (AUDIT_2026-12-01, wtHFIX). No database.
 */
import fs from 'node:fs';
import { describe, expect, it } from 'vitest';
import { LEGACY_OUTCOME_OF, NEXT_STEPS } from '../../api/_services/casework.js';

const read = (p) => fs.readFileSync(new URL(`../../${p}`, import.meta.url), 'utf8');

describe('AUD-210 / AUD-215 — closure codes say what happened', () => {
  it('AUD-210: an orientation indicated at intake records no SERVICE_DELIVERED (no Referral row exists yet) and is labelled as an indication', () => {
    expect(NEXT_STEPS.REFERRAL.service).toBe('UNKNOWN');
    expect(read('api/_services/casework-intake.js')).toMatch(/step\.service && step\.service !== 'UNKNOWN'/);
    expect(read('src/lib/caseworkLabels.js')).toMatch(/'casework:next\.referral', 'Orientation indiquée \(envoi à préparer dans Coordination\)'/);
    for (const l of ['en', 'de', 'tr', 'uk', 'ar']) expect(JSON.parse(read(`src/i18n/locales/${l}/casework.json`))['next.referral']).toBeTruthy();
  });
  it('AUD-215: a one-off help is never « Accompagnement réalisé » on the case; its own code ONE_OFF_DONE stays on the episode', () => {
    expect(LEGACY_OUTCOME_OF.ONE_OFF_DONE).toBe('OTHER');
    expect(NEXT_STEPS.ONE_OFF_INTERVENTION.closeWith).toBe('ONE_OFF_DONE');
    expect(Object.entries(LEGACY_OUTCOME_OF).filter(([, v]) => v === 'SUPPORT_COMPLETED').map(([k]) => k).sort()).toEqual(['GOALS_MET', 'GOALS_PARTLY_MET']);
  });
});

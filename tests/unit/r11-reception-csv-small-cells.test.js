/**
 * R11 opening review — AIPD R11-2-R (pro.reception) risk R2: the structure's indicator CSV (org-stats.js reportCsv) published the walk-in visit counts as
 * they are, while small outcome cells were masked. The walk-in cells now follow the same small-cell rule (K_MIN, « <5 »), and the total is the sum of the
 * PUBLISHED cells only (the closed-cases rule): total minus a published cell can never give back a masked one. « Not measured » (capability closed) stays empty.
 */
import { describe, expect, it, vi } from 'vitest';

vi.mock('../../src/db/index.js', () => ({ db: {} }));
const walkIn = { current: /** @type {any} */ (null) };
vi.mock('../../api/_services/reception.js', () => ({ receptionIndicators: vi.fn(async () => walkIn.current) }));
const { K_MIN, reportCsv, walkInCsvRows } = await import('../../api/_services/org-stats.js');

const rowsOf = (/** @type {any} */ w) => Object.fromEntries(walkInCsvRows(w));
// a fake database: the membership check passes, the counters are zero, no outcome
const db = { execute: vi.fn(async () => ({ rows: [{ ok: 1, appointments: 0, cancelled: 0, attended: 0, noShow: 0 }] })) };
const ctx = { structureId: 's1', userId: 'u1', role: 'STRUCTURE_ADMIN' };

describe('walk-in visits in the structure CSV: small cells masked', () => {
  it('K_MIN is the shared threshold (5)', () => { expect(K_MIN).toBe(5); });
  it('every cell at or above K_MIN: published as is', () => {
    expect(rowsOf({ total: 12, anonymous: 7, identified: 5 })).toEqual({ accueil_passages_total: 12, accueil_passages_anonymes: 7, accueil_passages_identifies: 5 });
  });
  it('a small identified cell is masked and the total excludes it (no differencing)', () => {
    const r = rowsOf({ total: 9, anonymous: 7, identified: 2 });
    expect(r.accueil_passages_identifies).toBe(`<${K_MIN}`);
    expect(r.accueil_passages_anonymes).toBe(7);
    expect(r.accueil_passages_total).toBe(`7 (hors cellules < ${K_MIN})`);
    expect(JSON.stringify(r)).not.toMatch(/\b9\b|\b2\b/);
  });
  it('a small anonymous cell is masked the same way; both small: nothing below K_MIN is disclosed', () => {
    expect(rowsOf({ total: 9, anonymous: 3, identified: 6 })).toEqual({ accueil_passages_total: `6 (hors cellules < ${K_MIN})`, accueil_passages_anonymes: `<${K_MIN}`, accueil_passages_identifies: 6 });
    expect(rowsOf({ total: 4, anonymous: 3, identified: 1 })).toEqual({ accueil_passages_total: `0 (hors cellules < ${K_MIN})`, accueil_passages_anonymes: `<${K_MIN}`, accueil_passages_identifies: `<${K_MIN}` });
  });
  it('zero is a small cell too (it says nobody came); « not measured » (capability closed) stays empty', () => {
    expect(rowsOf({ total: 5, anonymous: 5, identified: 0 }).accueil_passages_identifies).toBe(`<${K_MIN}`);
    expect(rowsOf(null)).toEqual({ accueil_passages_total: null, accueil_passages_anonymes: null, accueil_passages_identifies: null });
  });
  it('reportCsv uses it: an identified count of 2 never appears in the export', async () => {
    walkIn.current = { total: 9, anonymous: 7, identified: 2, byChannel: {} };
    const out = await reportCsv(ctx, 'month', db, {});
    expect(out.ok).toBe(true);
    expect(out.csv).toMatch(/accueil_passages_identifies,<5\r\n/);
    expect(out.csv).toMatch(/accueil_passages_anonymes,7\r\n/);
    expect(out.csv).toMatch(/accueil_passages_total,7 \(hors cellules < 5\)\r\n/);
    walkIn.current = null;
    expect((await reportCsv(ctx, 'month', db, {})).csv).toMatch(/accueil_passages_identifies,\r\n/);
  });
});

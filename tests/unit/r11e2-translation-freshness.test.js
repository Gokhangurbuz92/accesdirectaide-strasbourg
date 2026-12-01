/**
 * R11-E2 (CC:OPP-11, GPT:O020) — each language keeps its own « version FR de référence »; a French change makes only the languages made from the older
 * French STALE (never shown); a machine translation is a draft until a recorded human review.
 */
import { describe, expect, it } from 'vitest';
import { SCHEMA, publicView, sourceHash, translationFreshness } from '../../api/lib/contentTranslation.js';

const aide = { slug: 'x', titre: 'Aide au logement', description: 'Réduit le loyer.', cest_quoi: 'Une aide mensuelle.' };
const changed = { ...aide, cest_quoi: 'Une aide mensuelle versée par la Caf.' };
const entry = (ref, review = null) => ({ engine: 'translategemma:4b', translatedAt: '2026-11-01T00:00:00Z', sourceHash: ref, sourceVerifiedAt: '2026-10-30', review,
  fields: { titre: { text: 'Housing benefit', status: review ? 'human_reviewed' : 'auto_checked' } } });

describe('R11-E2 translation freshness', () => {
  it('a language made from the current French is shown (as a draft unless reviewed); one made from an older French is outdated', () => {
    const file = { schema: SCHEMA, source: { hash: sourceHash('aide', changed), verifiedAt: '2026-11-20' }, translations: { en: entry(sourceHash('aide', changed)), de: entry(sourceHash('aide', aide)) } };
    const en = publicView(file, 'en', 'aide', changed);
    expect(en).toMatchObject({ status: 'auto_checked', draft: true, fields: { titre: 'Housing benefit' } });
    expect(en.reference).toEqual({ hash: sourceHash('aide', changed), verifiedAt: '2026-10-30' });
    expect(publicView(file, 'de', 'aide', changed)).toMatchObject({ status: 'outdated', fields: {} });
    const reviewed = { ...file, translations: { en: entry(sourceHash('aide', changed), { by: 'Relectrice', at: '2026-11-21' }) } };
    expect(publicView(reviewed, 'en', 'aide', changed)).toMatchObject({ status: 'human_reviewed', draft: false });
  });
  it('older files without a per-language reference fall back to the file source (unchanged behaviour)', () => {
    const legacy = { schema: SCHEMA, source: { hash: sourceHash('aide', aide) }, translations: { en: { ...entry(undefined), sourceHash: undefined } } };
    expect(publicView(legacy, 'en', 'aide', aide).status).toBe('auto_checked');
    expect(publicView(legacy, 'en', 'aide', changed).status).toBe('outdated');
  });
  it('the freshness report says CURRENT / STALE / MISSING, the French reference, and machine draft vs reviewed, per language', () => {
    const file = { schema: SCHEMA, source: { hash: sourceHash('aide', changed) }, translations: { en: entry(sourceHash('aide', changed)), de: entry(sourceHash('aide', aide), { by: 'R', at: '2026-11-02' }) } };
    const f = translationFreshness(file, 'aide', changed, ['en', 'de', 'ar']);
    expect(f.en).toMatchObject({ state: 'CURRENT', machineDraft: true, reviewed: false, referenceVerifiedAt: '2026-10-30' });
    expect(f.de).toMatchObject({ state: 'STALE', machineDraft: false, reviewed: true });
    expect(f.ar).toMatchObject({ state: 'MISSING' });
  });
});

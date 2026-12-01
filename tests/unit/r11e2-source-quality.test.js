/**
 * R11-E2 (CC:OPP-06/24, GPT:O004; D3 §19) — source quality on top of the verification chain: freshness SLA per publisher, successor chains, conflicting
 * official readings, court / appeal sources never automatic, rules whose fiche changed after their review, the explained notice, and the public
 * contradiction register's refusals. Pure functions only (the real-PostgreSQL pass is tests/integration/r11e2-trust-intelligence-db.test.js).
 */
import fs from 'node:fs';
import { describe, expect, it, vi } from 'vitest';

vi.mock('../../src/db/index.js', () => ({ db: {} }));
const Q = await import('../../api/_services/verification/source-quality.js');
const register = JSON.parse(fs.readFileSync(new URL('../../data/rules/rights-rules.v1.json', import.meta.url), 'utf8'));
const NOW = new Date('2026-12-01T12:00:00Z');
const daysAgo = (n) => new Date(NOW.getTime() - n * 864e5);

describe('R11-E2 source quality (pure)', () => {
  it('freshness SLA per publisher: the cadence decides; retired, paused and never-read sources are named as such', () => {
    expect(Q.sourceFreshness({ sourceId: 'caf', updateFrequency: 'hebdomadaire', status: 'ACTIVE', lastSuccessAt: daysAgo(10) }, NOW)).toMatchObject({ flag: 'FRESH', slaDays: 14, ageDays: 10 });
    expect(Q.sourceFreshness({ sourceId: 'caf', updateFrequency: 'hebdomadaire', status: 'ACTIVE', lastSuccessAt: daysAgo(15) }, NOW)).toMatchObject({ flag: 'STALE', ageDays: 15 });
    expect(Q.sourceFreshness({ sourceId: 'dila', updateFrequency: 'quotidienne', status: 'ACTIVE', lastSuccessAt: daysAgo(4) }, NOW).flag).toBe('STALE');
    expect(Q.sourceFreshness({ sourceId: 'x', updateFrequency: 'mensuelle', status: 'ACTIVE', lastSuccessAt: null }, NOW).flag).toBe('NEVER_READ');
    expect(Q.sourceFreshness({ sourceId: 'legifrance', updateFrequency: 'continue', status: 'ACTIVE', lastSuccessAt: null }, NOW).flag).toBe('FRESH');
    expect(Q.sourceFreshness({ sourceId: 'x', status: 'DISABLED', lastSuccessAt: daysAgo(400) }, NOW).flag).toBe('RETIRED');
    expect(Q.contentFreshness({ date_verification: daysAgo(50) }, { updateFrequency: 'hebdomadaire' }, NOW)).toMatchObject({ flag: 'STALE', limitDays: 44 });
    expect(Q.contentFreshness({ date_verification: daysAgo(40) }, { updateFrequency: 'mensuelle' }, NOW).flag).toBe('FRESH');
    expect(Q.contentFreshness({ date_verification: null }, null, NOW).flag).toBe('NEVER_VERIFIED');
  });

  it('successor chains are followed to the active source; a loop or a retired end is a problem for a person', () => {
    const e = [{ sourceId: 'a', status: 'DISABLED', successorSourceId: 'b' }, { sourceId: 'b', status: 'DISABLED', successorSourceId: 'c' }, { sourceId: 'c', status: 'ACTIVE' },
      { sourceId: 'x', status: 'DISABLED', successorSourceId: 'y' }, { sourceId: 'y', status: 'DISABLED', successorSourceId: 'x' }, { sourceId: 'r', status: 'DISABLED', successorSourceId: 's' }, { sourceId: 's', status: 'ERROR' },
      { sourceId: 'u', status: 'DISABLED', successorSourceId: 'nowhere' }];
    expect(Q.successorChain(e, 'a')).toEqual({ chain: ['a', 'b', 'c'], active: 'c', problem: null });
    expect(Q.successorChain(e, 'x').problem).toBe('CYCLE');
    expect(Q.successorChain(e, 'r').problem).toBe('ENDS_RETIRED');
    expect(Q.successorChain(e, 'u').problem).toBe('UNKNOWN_SUCCESSOR');
  });

  it('court and appeal decisions are a category of their own, always for expert review; laws and official information are not', () => {
    for (const u of ['https://www.legifrance.gouv.fr/juri/id/JURITEXT000046', 'https://www.legifrance.gouv.fr/ceta/id/CETATEXT000048', 'https://www.courdecassation.fr/decision/123',
      'https://www.conseil-etat.fr/fr/arianeweb/CE/decision/2025', 'https://www.legifrance.gouv.fr/constit/id/CONSTEXT0001']) {
      expect(Q.sourceCategory(u), u).toBe('COURT_DECISION'); expect(Q.requiresExpertReview(u)).toBe(true);
    }
    expect(Q.sourceCategory('https://www.legifrance.gouv.fr/codes/article_lc/LEGIARTI000031087615')).toBe('LEGAL_TEXT');
    expect(Q.sourceCategory('https://www.service-public.gouv.fr/particuliers/vosdroits/F19778')).toBe('OFFICIAL_INFO');
    expect(Q.requiresExpertReview('https://www.caf.fr/allocataires')).toBe(false);
    expect(Q.sourceCategory('not a url')).toBe('UNKNOWN');
  });

  it('the chain never takes a court decision as an automatic authority (fail closed)', async () => {
    vi.resetModules();
    const { authorityFor } = await import('../../api/_services/verification/chain.js');
    const ctx = { registry: [{ sourceId: 'legifrance', trustedDomains: ['legifrance.gouv.fr'], capabilities: ['textes', 'aides'] }] };
    expect(authorityFor(ctx, 'https://www.legifrance.gouv.fr/juri/id/JURITEXT000046', 'aide')).toMatchObject({ ok: false, court: true });
    expect(authorityFor(ctx, 'https://www.legifrance.gouv.fr/codes/article_lc/LEGIARTI000031087615', 'aide').ok).toBe(true);
  });

  it('conflicting readings are detected, never settled; the register\'s own conflict (RSA jeune actif age bounds) is one', () => {
    const c = Q.detectConflicts([
      { entityType: 'aide', entityId: 'a1', field: 'delai', sourceId: 'caf', value: '2 mois' },
      { entityType: 'aide', entityId: 'a1', field: 'delai', sourceId: 'sp', value: '3 mois' },
      { entityType: 'aide', entityId: 'a2', field: 'age', sourceId: 'caf', value: '18 ans' },
      { entityType: 'aide', entityId: 'a2', field: 'age', sourceId: 'sp', value: '18  ans' },
    ]);
    expect(c).toHaveLength(1);
    expect(c[0]).toMatchObject({ key: 'aide:a1:delai', publishable: false });
    const reg = Q.detectConflicts(Q.registerReadings(register));
    expect(reg.map((x) => x.key)).toContain('rule:rsa:activity_young');
    expect(reg.find((x) => x.key === 'rule:rsa:activity_young').values.map((v) => v.sourceUrl)).toContain('https://www.service-public.gouv.fr/particuliers/vosdroits/F286');
  });

  it('a rule whose official fiche changed after it was read is found, with an explained notice that names counts, never people', () => {
    const metas = new Map([['F19778', { importantChangeAt: '2026-11-20' }], ['F286', { importantChangeAt: '2025-01-01' }]]);
    const ch = Q.ruleSourceChanges(register, metas);
    expect(ch.map((x) => `${x.rightId}@${x.ficheId}`)).toEqual(['rsa@F19778']);
    expect(ch[0]).toMatchObject({ changedAt: '2026-11-20', readOn: '2026-04-01', status: 'OWNER_VALIDATED' });
    const text = Q.changeNotice(ch[0], { aides: [{ id: 'a' }], demarches: [], rules: ['rsa'], plans: 3 });
    expect(text).toContain('F19778'); expect(text).toContain('1 aide(s)'); expect(text).toContain('3 étape(s)');
    expect(text).toContain('rien n’est publié automatiquement');
    expect(Q.ficheIdsOf(register.rights.find((r) => r.id === 'rsa'))).toEqual(['F19778', 'F286']);
  });

  it('the public contradiction register takes only reviewed, neutral, non-personal entries about texts', () => {
    const item = { id: 'i', entityType: 'rule', reason: 'SOURCE_CONFLICT', status: 'resolved', title: 'RSA', details: { review: { by: 'a@x', at: '2026-12-01' }, values: [{ sourceUrl: 'https://www.service-public.gouv.fr/particuliers/vosdroits/F286' }] } };
    const text = 'Deux pages officielles donnent des bornes d’âge différentes pour le RSA jeune actif.';
    expect(Q.publicationRefusal(item, text)).toBeNull();
    expect(Q.publicationRefusal({ ...item, details: {} }, text)).toBe('NOT_REVIEWED');
    expect(Q.publicationRefusal({ ...item, reason: 'SOURCE_STALE' }, text)).toBe('NOT_A_CONTRADICTION');
    expect(Q.publicationRefusal({ ...item, entityType: 'structure' }, text)).toBe('NOT_PUBLIC_ENTITY');
    expect(Q.publicationRefusal(item, `${text} Contact : jean.dupont@example.test`)).toBe('PERSONAL_DATA');
    expect(Q.publicationRefusal(item, `${text} C’est une fraude de la Caf.`)).toBe('NOT_NEUTRAL');
    expect(Q.publicationRefusal(item, `${text} Vous avez droit au RSA.`)).toBe('ENTITLEMENT_CLAIM');
    expect(Q.publicationRefusal(item, 'trop court')).toBe('PUBLIC_TEXT_LENGTH');
    const pub = Q.publicEntry({ ...item, details: { ...item.details, notice: 'INTERNAL EVIDENCE', publicRegister: { published: true, text, publishedAt: '2026-12-01' } } });
    expect(pub).toMatchObject({ kind: 'CONTRADICTION', status: 'RESOLVED', text, officialSources: ['https://www.service-public.gouv.fr/particuliers/vosdroits/F286'] });
    expect(JSON.stringify(pub)).not.toContain('INTERNAL EVIDENCE');
    expect(JSON.stringify(pub)).not.toContain('a@x');
  });

  it('a finding already reviewed is recognised by its fingerprint (same facts → same fingerprint; changed facts → new)', () => {
    expect(Q.fingerprintOf('SOURCE_STALE', 'caf', { lastSuccessAt: '2026-11-01' })).toBe(Q.fingerprintOf('SOURCE_STALE', 'caf', { lastSuccessAt: '2026-11-01' }));
    expect(Q.fingerprintOf('SOURCE_STALE', 'caf', { lastSuccessAt: '2026-11-01' })).not.toBe(Q.fingerprintOf('SOURCE_STALE', 'caf', { lastSuccessAt: '2026-11-08' }));
  });
});

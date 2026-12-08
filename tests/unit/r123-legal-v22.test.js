// @vitest-environment node
/**
 * R12.3 (08/12/2026) — owner decisions D-2026-12-08-01 (L-03), -02 (L-04), -03 (L-12), -04 (L-14): notice v22 states exactly the deletions that run, the
 * Mon Parcours and action-plan lines no longer say « pas encore activé(e)s », and the legal summary pages never imply an external legal review.
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import * as L from '../../src/config/legal-drafts.js';
import { LEGAL_DOCS_LABEL, legalSummaryLabel } from '../../src/config/legal-documents.js';

const { RETENTION_POLICY, policyDays } = await import('../../api/_services/retention-policy.js');
const { PURGE_STEPS } = await import('../../api/_handlers/cron/gdpr-purge.js');
const STEP = Object.fromEntries(PURGE_STEPS.map((s) => [s.id, s]));
const keysOf = (doc) => Object.fromEntries(L.draftTextKeys(doc));
const N21 = keysOf(L.LEGAL_DRAFT_DOCUMENTS_V21_NOTICE[0]);
const N22 = keysOf(L.LEGAL_DRAFT_DOCUMENTS_V22_NOTICE[0]);
const NEW_STEPS = ['testimonialsPendingExpired', 'testimonialSkeletonsDeleted', 'testimonialReportsDeleted', 'parcoursClosedStepsDeleted'];
const STORY_IDS = L.LEGAL_DRAFTS_V22_STORY_STEPS.map(([id]) => id);
const LANGS = ['en', 'tr', 'ar', 'de', 'uk'];
const tr = (l) => JSON.parse(readFileSync(`src/i18n/locales/${l}/legaldraft.json`, 'utf8'));

describe('notice v22: the running deletions', () => {
  it('is the newest notice version and an approvable token', () => {
    expect(L.LEGAL_DRAFTS_V22_NOTICE).toBe('v22-2026-12-08');
    expect(L.latestDraftVersionOf('notice-confidentialite')).toBe('v22-2026-12-08');
    expect(L.knownApprovalToken('notice-confidentialite@v22-2026-12-08')).toBe(true);
    expect(L.approvedVersionOf('notice-confidentialite', 'notice-confidentialite@v21-2026-12-03')).toBe('v21-2026-12-03');   // v22 never in force by itself
    expect(L.approvedVersionOf('notice-confidentialite', 'notice-confidentialite@v22-2026-12-08')).toBe('v22-2026-12-08');
  });

  // EXPECTED TO FAIL until the main session records the R12.3 approvals (approvedSteps: dry run read, backup verified) in api/_services/retention-policy.js:
  // the text must never name a step that is not approved, nor miss one that is.
  it('names exactly the steps of RETENTION_POLICY.approvedSteps (one to one)', () => {
    expect(Object.keys(L.LEGAL_DRAFTS_V22_RUNNING_DELETIONS).sort()).toEqual(Object.keys(RETENTION_POLICY.approvedSteps).sort());
  });

  it('v22 = v21 running list + the L-03 / L-04 steps (+ the story steps while LEGAL_DRAFTS_V22_STORY_STEPS is not empty), every one a real step', () => {
    const v21 = Object.keys(L.LEGAL_DRAFTS_V21_RUNNING_DELETIONS);
    expect(Object.keys(L.LEGAL_DRAFTS_V22_RUNNING_DELETIONS).sort()).toEqual([...v21, ...NEW_STEPS, ...STORY_IDS].sort());
    for (const id of Object.keys(L.LEGAL_DRAFTS_V22_RUNNING_DELETIONS)) expect(STEP[id], id).toBeTruthy();
    for (const id of STORY_IDS) expect(['storiesPendingExpired', 'storySkeletonsDeleted', 'storyReportsDeleted']).toContain(id);
  });

  it('every phrase states the real duration of its step (jours / mois) and p1_v22 lists them, the job-offer marking last', () => {
    const p1 = N22['retention.p1_v22'];
    const DUR = { testimonialsPendingExpired: /60 jours/, testimonialSkeletonsDeleted: /12 mois/, testimonialReportsDeleted: /90 jours/, parcoursClosedStepsDeleted: /24 mois/,
      storiesPendingExpired: /60 jours/, storySkeletonsDeleted: /12 mois/, storyReportsDeleted: /90 jours/ };
    const DAYS = { '60 jours': 60, '90 jours': 90, '12 mois': 365, '24 mois': 730 };
    for (const [id, phrase] of Object.entries(L.LEGAL_DRAFTS_V22_RUNNING_DELETIONS)) {
      expect(p1, id).toContain(phrase);
      if (DUR[id]) { const m = phrase.match(DUR[id]); expect(m, id).toBeTruthy(); expect(DAYS[m[0]], id).toBe(policyDays(RETENTION_POLICY, STEP[id].durationKey)); }
    }
    expect(p1).toContain(`S'y ajoute ${L.LEGAL_DRAFTS_V22_RUNNING_DELETIONS.jobListingsExpiredMarked}.`);
    expect(Object.keys(L.LEGAL_DRAFTS_V22_RUNNING_DELETIONS).at(-1)).toBe('jobListingsExpiredMarked');
    expect(p1).toContain('Pour toutes les autres durées de cette section, la suppression automatique n\'est pas encore activée.');
    expect(p1).not.toMatch(/\b(huit|sept|neuf|onze|douze|quinze)\b|\b\d+ (suppressions|étapes)\b/);   // no literal count
    expect(p1.replace(/S'y ajoute[^.]*\.\s*/, '')).toBe(N21['retention.p1_v21'].replace(/que pour [^]*?S'y ajoute[^.]*\.\s*/, `que pour ${Object.values(L.LEGAL_DRAFTS_V22_RUNNING_DELETIONS).slice(0, -1).join(' ; ')}. `));
  });

  it('the anonymised testimonial keeps no text and no name; the steps spare legal holds, restrictions and open requests', () => {
    expect(L.LEGAL_DRAFTS_V22_RUNNING_DELETIONS.testimonialsPendingExpired).toMatch(/texte et nom affiché effacés, retrait de votre accord enregistré/);
    const src = readFileSync('api/_services/gdpr-purge-expansion-steps.js', 'utf8');
    expect(src).toMatch(/SET status = 'withdrawn', body = NULL, "displayName" = NULL/);
    expect(src).toMatch(/pendingWhereT = \(ctx\) => sql`t\.status = 'pending' AND t\."submittedAt" < \$\{ctx\.cutoff\('TESTIMONIAL_PENDING_DAYS'\)\} AND \$\{safe\(/);
    expect(readFileSync('api/_handlers/cron/gdpr-purge.js', 'utf8')).toMatch(/parcoursClosedStepsWhere = \(before\) => and\(inArray\(ParcoursItem\.status, \[\.\.\.PARCOURS_CLOSED_STATES\]\), sql`\$\{parcoursClosedAtSql\} < \$\{before\}`,\s*sql`NOT \$\{heldSql\(ParcoursItem\.id, ParcoursItem\.userId\)\}`, sql`NOT \$\{personProtectedSql\(ParcoursItem\.userId\)\}`\)/);
  });
});

describe('notice v22: Mon Parcours, action plan, testimonials and stories', () => {
  it('parcours_v22 and action_plan_v22 no longer say « pas encore activé(e)s »; everything else of those lines is unchanged', () => {
    expect(N22['retention.parcours_v22']).toBe(N21['retention.parcours_v20'].replace(' L\'effacement automatique à 24 mois, et l\'avis qui le précède, ne sont pas encore activés.', ''));
    expect(N22['retention.parcours_v22']).not.toMatch(/pas encore/);
    expect(N22['retention.parcours_v22']).toMatch(/vous pouvez la supprimer à tout moment/);   // mon-espace.js removeItem: any state
    expect(N22['retention.action_plan_v22']).not.toMatch(/pas encore/);
    expect(N22['retention.action_plan_v22']).toMatch(/effacé avec elle\.$/);
    expect(N22['retention.parcours_v20']).toBeUndefined();
    expect(N22['retention.action_plan_v20']).toBeUndefined();
  });

  it('the 30-day notice is shown exactly when the step executes (citizen-inbox stepWillExecute)', () => {
    const src = readFileSync('api/_services/citizen-inbox.js', 'utf8');
    expect(src).toMatch(/stepWillExecute\(policy, opts\.env \|\| process\.env, \{ id: 'parcoursClosedStepsDeleted', durationKey: 'PARCOURS_CLOSED_STEP_DAYS' \}\)/);
    expect(src).toMatch(/\(keep\.days - 30\)/);
  });

  it('content: the stories caveat appears only when the story steps are left out', () => {
    if (STORY_IDS.length) { expect(N22['retention.content_v14']).toBe(N21['retention.content_v14']); expect(N22['retention.content_v22']).toBeUndefined(); }
    else expect(N22['retention.content_v22']).toMatch(/Pour les histoires, la suppression automatique à ces échéances n'est pas encore activée\.$/);
  });

  it('the rest of the notice is v21 byte for byte', () => {
    const changed = new Set(['retention.p1_v21', 'retention.parcours_v20', 'retention.action_plan_v20', 'retention.content_v14']);
    for (const [k, v] of Object.entries(N21)) if (!changed.has(k)) expect(N22[k], k).toBe(v);
  });
});

describe('notice v22: translations', () => {
  it.each(LANGS)('%s has every v22 key, the new lines without « not yet », the running list longer than v21', (l) => {
    const d = tr(l); const P = 'privacyNotice.retention.';
    // content_v22 exists only while the story steps are left out (no orphan key: tests/unit/v2-legal-review-v6.test.js)
    for (const k of ['p1_v22', 'parcours_v22', 'action_plan_v22', ...(STORY_IDS.length ? [] : ['content_v22'])]) expect(d[P + k], `${l} ${k}`).toBeTruthy();
    if (STORY_IDS.length) expect(d[P + 'content_v22'], `${l} content_v22`).toBeUndefined();
    expect(d[P + 'p1_v22'].length).toBeGreaterThan(d[P + 'p1_v21'].length + 300);
    expect(d[P + 'parcours_v22'].length).toBeLessThan(d[P + 'parcours_v20'].length);
    expect(d[P + 'p1_v22']).toContain('Mon Parcours');
    expect(d[P + 'p1_v22']).toContain('Mon Espace');
  });
});

describe('L-12: legal summary status line', () => {
  it('a page without an approved source text keeps a draft label, without implying a legal review', () => {
    expect(LEGAL_DOCS_LABEL).toBe('Version projet du 4 novembre 2026 — texte non encore approuvé par le responsable du traitement');
    expect(legalSummaryLabel('la notice de confidentialité', null)).toBe(LEGAL_DOCS_LABEL);
    expect(LEGAL_DOCS_LABEL).not.toMatch(/relecture|avocat|DPO|délégué|juriste|expert/i);
  });

  it('the summary of an approved text names it, its version and who approved it — never an external review', () => {
    const label = legalSummaryLabel('la notice de confidentialité', 'v22-2026-12-08');
    expect(label).toBe('Cette page est un résumé. Texte en vigueur : la notice de confidentialité, version v22-2026-12-08, approuvée par le responsable du traitement.');
    expect(label).not.toMatch(/relecture|projet|avocat|DPO|délégué|juriste|expert/i);
  });

  it('no page shows « relecture juridique en cours »', () => {
    for (const f of ['src/pages/MentionsLegales.jsx', 'src/pages/Confidentialite.jsx', 'src/pages/Cookies.jsx', 'src/pages/CGU.jsx', 'src/config/legal-documents.js']) {
      expect(readFileSync(f, 'utf8'), f).not.toMatch(/relecture juridique en cours/);
    }
    expect(readFileSync('src/pages/Confidentialite.jsx', 'utf8')).toMatch(/legalSummaryLabel\('la notice de confidentialité', noticeVersion\)/);
  });
});

describe('FALC: the Mon Parcours deletion block follows notice v22', () => {
  it('the block exists, is plain, and is shown only once notice v22 (or newer) is in force', async () => {
    const { FALC_PAGE_DRAFTS } = await import('../../src/content/falc/citizenPages.fr.js');
    const { falcBlockShown } = await import('../../src/content/falc/falcGate.js');
    const block = FALC_PAGE_DRAFTS.actionPlan.blocks.find((b) => b.requiresApproved);
    expect(block.requiresApproved).toBe('notice-confidentialite@v22-2026-12-08');
    expect(block.lines).toEqual(['Vous pouvez supprimer une démarche quand vous voulez.', 'Une démarche finie est effacée après 2 ans.', 'Un message vous prévient 1 mois avant.', 'Avant, vous pouvez garder une copie.']);
    expect(falcBlockShown(block, 'notice-confidentialite@v21-2026-12-03')).toBe(false);
    expect(falcBlockShown(block, '')).toBe(false);
    expect(falcBlockShown(block, 'cgu-citoyen@v14-2026-11-24,notice-confidentialite@v22-2026-12-08')).toBe(true);
    expect(falcBlockShown(FALC_PAGE_DRAFTS.actionPlan.blocks[0], '')).toBe(true);
  });
});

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

describe('AUD-217 / AUD-219 / AUD-224 / AUD-227 — one definition per indicator', async () => {
  const { metricDictionary, validateMetricDictionary } = await import('../../api/lib/metric-dictionary.js');
  const { METRICS } = await import('../../api/lib/observatory-metrics.js');
  const { INDICATOR_METRICS } = await import('../../api/_services/rdv-allocation-indicators.js');
  const { PENDING_REQUEST_STATUSES } = await import('../../api/_services/outcome-metrics.js');
  const dict = metricDictionary();
  it('AUD-217: the structure-internal request facts are not observatory (territory) entries; every remaining territory mirror discloses at territory level', () => {
    expect(validateMetricDictionary(dict)).toEqual([]);
    expect(METRICS.some((m) => /^appointment_request_|^appointment_auto_allocated$|^appointment_transfer_proposed$|^waitlist_offer$|^allocation_fairness/.test(m.id))).toBe(false);
    for (const m of dict.metrics.filter((x) => x.level === 'TERRITORY')) expect(m.disclosure.level, m.id).toBe('TERRITORY');
  });
  it('AUD-224: every allocation indicator is a req.* metric of the dictionary (STRUCTURE, Paris calendar period); no French definition is hard-coded in the service', () => {
    for (const [k, id] of Object.entries(INDICATOR_METRICS)) {
      const m = dict.metrics.find((x) => x.id === id);
      expect(m, `${k} → ${id}`).toBeTruthy(); expect(m.level).toBe('STRUCTURE'); expect(m.period).toMatch(/Europe\/Paris/);
    }
    const src = read('api/_services/rdv-allocation-indicators.js');
    expect(src).not.toMatch(/INDICATOR_DEFINITIONS|Demandes de rendez-vous faites depuis/);
    expect(read('api/_handlers/pro/rdv-allocation.js')).toMatch(/pilotagePeriod\(kind\)/);
    expect(read('api/_services/outcome-metrics.js')).toMatch(/allocationIndicators\(s, period, db\)/);
    const labels = read('src/lib/pilotageLabels.js');
    for (const id of Object.values(INDICATOR_METRICS)) expect(labels, id).toContain(`'${id}': [`);
  });
  it('AUD-219: ops.requests_pending counts every pending request state (the v2 states of rdv-request-actions), and says so', () => {
    expect([...PENDING_REQUEST_STATUSES].sort()).toEqual(['alternative_proposed', 'clarification_requested', 'reassignment_proposed', 'requested']);
    const pending = read('api/_services/rdv-request-actions.js').match(/const PENDING_FOR_EXPIRY = \[([^\]]+)\]/)[1];
    for (const st of PENDING_REQUEST_STATUSES) expect(pending).toContain(`'${st}'`);
    const def = dict.metrics.find((m) => m.id === 'ops.requests_pending');
    for (const st of PENDING_REQUEST_STATUSES) expect(def.definition).toContain(st);
  });
  it('AUD-227: the coordination panel keeps one state per call (no « Chargement… » beside an error, no indicator failure read as a queue failure)', () => {
    const src = read('src/components/rdv/AllocationQueuePanel.jsx');
    expect(src).toMatch(/Promise\.allSettled/);
    expect(src).not.toMatch(/queue_error/);
    expect(src).toMatch(/failed\.queue \?[\s\S]*: !queue \?/);
    for (const id of ['allocation-queue-degraded', 'allocation-fairness-degraded', 'allocation-indicators-degraded']) expect(src).toContain(id);
  });
});

describe('AUD-218 / AUD-229 — notices say what they are, and who sends them', async () => {
  const { mailCatalogue } = await import('../../api/_utils/mail-catalogue.js');
  const { MAIL_KIND_OF_ACTION } = await import('../../api/_services/rdv-request-actions.js');
  const cat = mailCatalogue();
  it('AUD-218: a question, a proposal, an orientation proposal and a waiting-list offer are never sent as a refusal kind', () => {
    expect(MAIL_KIND_OF_ACTION).toEqual({ ACCEPT: 'appointment_confirmation', REFUSE: 'appointment_refusal', REQUEST_CLARIFICATION: 'appointment_question',
      PROPOSE_SLOT: 'appointment_proposal', REASSIGN_INTERNAL: 'appointment_proposal', PROPOSE_TRANSFER: 'appointment_transfer' });
    expect(read('api/_services/rdv-waitlist.js')).toMatch(/mailKind: 'waitlist_offer'/);
    expect(read('api/_services/rdv-waitlist.js')).not.toMatch(/mailKind: 'appointment_refusal'/);
    for (const lang of ['fr', 'en', 'tr', 'ar', 'de', 'uk']) for (const k of ['appointment_question', 'appointment_proposal', 'appointment_transfer', 'waitlist_offer']) {
      expect(cat[lang][k].subject, `${lang}/${k}`).toContain('Accès Direct Aide');
      expect(cat[lang][k].subject).not.toMatch(/refus|declin|reject|abgelehnt|ret|رفض|відмов/i);
    }
  });
  it('AUD-229: the recovery e-mails and notices name the single operator, never « Notre équipe » (six languages)', () => {
    const team = /Notre équipe|notre équipe|L’équipe va|Our team|our team|The team is|Ekibimiz|ekibimizin|Ekip,|فريقنا|الفريق|Unser Team|unserem Team|Das Team|Наша команда|нашою командою|Команда/;
    for (const lang of ['fr', 'en', 'tr', 'ar', 'de', 'uk']) for (const k of ['account_recovery', 'account_recovery_notice', 'account_recovery_pending', 'restriction_lift']) {
      expect(cat[lang][k].intro, `${lang}/${k}`).not.toMatch(team);
      expect(cat[lang][k].intro, `${lang}/${k}`).toContain('AccesDirectAide');
    }
    expect(read('api/_services/privacy-console.js')).not.toMatch(/[Nn]otre équipe/);
  });
});

describe('AUD-123 / AUD-225 — a unit manager sees their units, the administrator the structure', () => {
  it('the organisation, absences, fairness and pilotage stalled list go through managerScope (null = administrator only)', async () => {
    const { managerScope } = await import('../../api/_services/pro-org.js');
    expect(await managerScope({ role: 'structure_admin', userId: 'a', structureId: 's' }, { execute: async () => { throw new Error('no query for an administrator'); } })).toBeNull();
    const calls = [];
    const fake = { execute: async (q) => { calls.push(q); return { rows: calls.length === 1 ? [{ id: 'u1', parentId: null }, { id: 'u2', parentId: 'u1' }, { id: 'u3', parentId: null }]
      : calls.length === 2 ? [{ id: 'u1' }] : [{ id: 'm1' }, { id: 'm2' }] }; } };
    const sc = await managerScope({ role: 'pro', userId: 'me', structureId: 's' }, fake);
    expect([...sc.unitIds].sort()).toEqual(['u1', 'u2']);   // the managed unit and its sub-unit, never a sibling
    expect([...sc.memberIds].sort()).toEqual(['m1', 'm2', 'me']);
    const org = read('api/_services/pro-org.js');
    expect(org.match(/await managerScope\(proCtx, database, \{ now \}\)/g)).toHaveLength(2);
    expect(read('api/_services/rdv-allocation.js')).toMatch(/managerScope\(proCtx, database, \{ now \}\)[\s\S]{0,300}NEUTRAL_MEMBER_LABEL_SQL/);
    // CR-01 C1 (01/12/2026): a member without a display name is never labelled by the sign-in address, whoever reads (manager or administrator)
    expect(read('api/_utils/member-label.js')).toContain("export const NEUTRAL_MEMBER_LABEL_SQL = sql`'Membre ' || right(u.id, 4)`;");   // 02/12/2026: one shared server helper
    expect(read('api/_services/rdv-allocation.js')).toContain("import { NEUTRAL_MEMBER_LABEL_SQL } from '../_utils/member-label.js';");
    expect(read('api/_services/rdv-allocation.js')).not.toMatch(/u\.email\) AS label|sql`u\.email`/);
    expect(read('api/_services/outcome-metrics.js')).toMatch(/stalledScope: scope \? 'UNITS' : 'STRUCTURE'/);
    expect(read('api/_services/referral-lifecycle.js')).toMatch(/enumerable: false/);
  });
});

describe('AUD-124 — the walk-in code is bound to the structure the person chose', () => {
  it('the hash input includes the structure: the same code hashes differently at another structure', async () => {
    const { linkTokenHash } = await import('../../api/_services/reception.js');
    expect(linkTokenHash('ABCDEFGH', 'org-a')).not.toBe(linkTokenHash('ABCDEFGH', 'org-b'));
    expect(linkTokenHash('ABCDEFGH', 'org-a')).toMatch(/^rcp:[0-9a-f]{64}$/);
    const src = read('api/_services/reception.js');
    expect(src).toMatch(/linkTokenHash\(code, target\.id\)/);
    expect(src).toMatch(/linkTokenHash\(code, ctx\.structureId\)/);
    expect(src).toMatch(/STRUCTURE_REQUIRED/);
    expect(read('src/pages/CompteCodePassage.jsx')).toMatch(/disabled=\{busy \|\| !place\}/);
  });
});

describe('AUD-125 — the AUD-112 conditional approval in news, stories and employment', () => {
  it('each approve takes the reviewed version and publishes only by compare-and-set on it; the admin screens send it', () => {
    for (const p of ['api/_services/news/editorial-workflow.js', 'api/_services/job-board.js', 'api/_services/community-stories.js']) {
      const src = read(p);
      expect(src, p).toMatch(/changedSinceReview\(expectedUpdatedAt, row\.updatedAt\)\) throw err\('CHANGED_SINCE_REVIEW', 409\)/);
      expect(src, p).toMatch(/eq\((Actualite|JobListing|CommunityStory)\.updatedAt, row\.updatedAt\)/);
    }
    for (const p of ['api/_handlers/admin/news-editorial.js', 'api/_handlers/admin/employment.js', 'api/_handlers/admin/stories.js']) expect(read(p), p).toMatch(/approve\(actor, id, b\.expectedUpdatedAt\)/);
    for (const p of ['src/pages/admin/NewsEditorial.jsx', 'src/pages/admin/JobBoardAdmin.jsx', 'src/pages/admin/StoriesAdmin.jsx']) expect(read(p), p).toMatch(/action: 'approve', id: (current|item)\.id, expectedUpdatedAt: (current|item)\.updatedAt/);
  });
});

describe('AUD-226 — one resource centre / directory entry per audience', async () => {
  const { TOOL_ITEMS, WIDGET_ITEMS, authorised } = await import('../../src/lib/proWorkspaceItems.js');
  it('the workspace links the professional entries (as the navigation), gated by the same module; trames come through trames.js', () => {
    expect(TOOL_ITEMS.directory.to).toBe('/pro/annuaire');
    expect(WIDGET_ITEMS.resource_centre.to).toBe('/pro/ressources');
    const perms = { admin: false, manager: false, coordinator: false };
    expect(authorised(TOOL_ITEMS.directory.requires, perms, { resources: false })).toBe(false);
    expect(authorised(TOOL_ITEMS.directory.requires, perms, { resources: true })).toBe(true);
    const src = read('api/_services/pro-resources.js');
    expect(src).toMatch(/import \{ registry \} from '\.\/trames\.js'/);
    expect(src).not.toMatch(/templateItems\(read\('data\/reference\/trames\/index\.v1\.json'\)/);
  });
});

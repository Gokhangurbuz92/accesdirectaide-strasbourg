/**
 * CR-01 (approved by the controller on 01/12/2026, OWNER_DECISIONS_2026-12-01.md D-2026-12-01-09 / -10): notice-confidentialite v18-2026-12-01,
 * cgu-professionnel v13-2026-12-01, conditions-structures v10-2026-12-01 and the other texts of CR-01 file 06; the four retention lines CR-01 decides
 * (policy cr01-2026-12-01-a7-365d); the release-preflight requirement for the R11 capabilities. French is canonical; the five translations are AI-drafted.
 * What this file pins: exactly the CR-01 passages change (hash of every version), the closed functions are described « lorsque … ouvert(e) », no unresolved
 * template variable or stale marker, the § 4 table equals the policy and the code, the translations carry every key with the same figures.
 */
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import * as L from '../../src/config/legal-drafts.js';
import { RETENTION_POLICY, policyDays, stepApprovalProblem, CR01_DECIDED_STEP_IDS } from '../../api/_services/retention-policy.js';
import { WAITLIST_ENTRY_DAYS } from '../../api/_services/rdv-waitlist.js';
import { RETENTION_DAYS as RECEPTION_DAYS, CODE_MINUTES } from '../../api/_services/reception.js';
import { RECOVERY_OPEN_CASE_DAYS_AFTER_HOLD, RECOVERY_HOLD_HOURS } from '../../api/_services/privacy-console.js';
import { r11LegalChecks, R11_LEGAL_TEXTS } from '../../scripts/release-preflight.mjs';

const sha = (/** @type {unknown} */ x) => createHash('sha256').update(JSON.stringify(x)).digest('hex');
const doc = (/** @type {any[]} */ list, /** @type {string} */ id) => list.find((d) => d.id === id);
const sec = (/** @type {any} */ d, /** @type {string} */ id) => d.sections.find((/** @type {any} */ s) => s.id === id);
const N = 'notice-confidentialite';
const v17 = doc(L.LEGAL_DRAFT_DOCUMENTS_V17_NOTICE, N); const v18 = doc(L.LEGAL_DRAFT_DOCUMENTS_V18_NOTICE, N);
const p12 = doc(L.LEGAL_DRAFT_DOCUMENTS_PRO_V12, 'cgu-professionnel'); const p13 = doc(L.LEGAL_DRAFT_DOCUMENTS_PRO_V13, 'cgu-professionnel');
const s9 = doc(L.LEGAL_DRAFT_DOCUMENTS_STRUCTURES_V9, 'conditions-structures'); const s10 = doc(L.LEGAL_DRAFT_DOCUMENTS_STRUCTURES_V10, 'conditions-structures');
const keysOf = (/** @type {any} */ d) => Object.fromEntries(L.draftTextKeys(d));
const changed = (/** @type {any} */ a, /** @type {any} */ b) => { const x = keysOf(a); const y = keysOf(b); return Object.keys(y).filter((k) => x[k] !== y[k]).sort(); };
const LANGS = ['en', 'de', 'tr', 'ar', 'uk'];
const loc = (/** @type {string} */ l) => JSON.parse(readFileSync(`src/i18n/locales/${l}/legaldraft.json`, 'utf8'));

describe('CR-01 — versions, status, order', () => {
  it('three new versions after notice v17, approved 01/12/2026, in force only once VITE_LEGAL_DOCS_APPROVED_VERSION names them', () => {
    expect([L.LEGAL_DRAFTS_V18_NOTICE, L.LEGAL_DRAFTS_PRO_V13, L.LEGAL_DRAFTS_STRUCTURES_V10]).toEqual(['v18-2026-12-01', 'v13-2026-12-01', 'v10-2026-12-01']);
    expect(L.LEGAL_DRAFT_VERSIONS.slice(-14, -10)).toEqual([L.LEGAL_DRAFTS_V17_NOTICE, 'v18-2026-12-01', 'v13-2026-12-01', 'v10-2026-12-01']);
    expect(L.LEGAL_DRAFTS_CR01_STATUS).toBe('APPROVED — approuvée le 01/12/2026 par le responsable (CR-01, D-2026-12-01-10), en vigueur à l’activation');
    expect(L.LEGAL_DRAFT_DOCUMENTS.map((d) => `${d.id}@${d.version}`)).toEqual(['cgu-citoyen@v14-2026-11-24', 'cgu-professionnel@v16-2026-12-03', 'conditions-structures@v13-2026-12-03', `${N}@v22-2026-12-08`]);   // D0303 (proposed 03/12/2026)   // D-2026-12-02-01 (signed with reservations): the newest drafts are v19 / v14 / v11
    // the Production value of today (R10: notice v17) keeps v17; v18 only when named
    const r10 = 'cgu-citoyen@v14-2026-11-24,notice-confidentialite@v17-2026-12-01,cgu-professionnel@v12-2026-11-25,conditions-structures@v9-2026-11-23';
    expect(L.approvedVersionOf(N, r10)).toBe('v17-2026-12-01'); expect(L.approvedVersionOf('cgu-professionnel', r10)).toBe('v12-2026-11-25');
    expect(L.approvedAtLeast(N, L.LEGAL_DRAFTS_V18_NOTICE, r10)).toBe(false);
    const cr01 = `${r10},notice-confidentialite@v18-2026-12-01,cgu-professionnel@v13-2026-12-01,conditions-structures@v10-2026-12-01`;
    for (const t of cr01.split(',')) expect(L.knownApprovalToken(t), t).toBe(true);
    expect([L.approvedVersionOf(N, cr01), L.approvedVersionOf('cgu-professionnel', cr01), L.approvedVersionOf('conditions-structures', cr01)]).toEqual(['v18-2026-12-01', 'v13-2026-12-01', 'v10-2026-12-01']);
    for (const k of ['notice-confidentialite', 'cgu-professionnel', 'conditions-structures']) expect(L.LEGAL_DRAFTS_CR01_CONDITIONS[k].length, k).toBeGreaterThan(1);
    // stale labels corrected (owner approvals of 24/11 and 25/11/2026)
    expect(L.LEGAL_DRAFTS_PRO_V12_STATUS).toMatch(/^APPROVED/); expect(L.LEGAL_DRAFTS_R4_STATUS).toMatch(/^APPROVED/);
  });
  it('hash pins: the earlier versions are unchanged byte for byte, the CR-01 versions are these exact texts', () => {
    // the approved bases, taken from the commit before this change (e760e674)
    expect(sha(L.LEGAL_DRAFT_DOCUMENTS_V17_NOTICE)).toBe('c8254c2b3aefce57a020c882c4c404071fb4f3b01f888fd47c9e541a4597b54b');
    expect(sha(L.LEGAL_DRAFT_DOCUMENTS_PRO_V12)).toBe('beb014adc7766b4989596d3ca4dd8d01cc4ceac46d6d1b20a3c4ed01f0f9163d');
    expect(sha(L.LEGAL_DRAFT_DOCUMENTS_STRUCTURES_V9)).toBe('c385326ebd50949110aeee72cb44df1fcab72759ed76efa0ac41a9c945e57d7c');
    // the CR-01 texts (a change of any French word needs a new version: the owner approves a version, not a file)
    expect(sha(L.LEGAL_DRAFT_DOCUMENTS_V18_NOTICE)).toBe('5325030ec6d60a0fdf5c53e0d60ece73b5e07434226f43adf67c81b704d70c08');
    expect(sha(L.LEGAL_DRAFT_DOCUMENTS_PRO_V13)).toBe('31ef409ed11490571a7314d7a350855d0ed8e6530fc236a0766c752b2f3ece2b');
    expect(sha(L.LEGAL_DRAFT_DOCUMENTS_STRUCTURES_V10)).toBe('0fb04e6b5c3439ca0dfc3c7cd429296eecd3ec0ac76db0f3150f44c0d9ce6bb6');
    expect(sha(L.LEGAL_DRAFTS_CR01_OTHER_TEXTS)).toBe('5a33fe0fa939057e544d2c6331e01e423611b76c3b0b0e79a9c8f3eda2d391c3');
  });
});

describe('CR-01 — exactly the CR-01 passages change', () => {
  it('notice v18 = v17 + the CR-01 passages only (R-01…R-06, B6, P18 / P19 / P26 / P27 / P28 / P31, § 3 bis, § 10, § 13)', () => {
    expect(v18.sections.map((/** @type {any} */ s) => s.id)).toEqual(v17.sections.map((/** @type {any} */ s) => s.id));
    expect(changed(v17, v18)).toEqual(['controller.p1_v18', 'moderation.p2_v18', 'moderation.p3_v18', 'processors.hds_v18', 'processors.microsoft_v18', 'processors.scalingo_v18', 'processors.sentry_v18',
      'purposes-later.p10b_v18', 'purposes-later.p1_v18', 'purposes-later.p5s_v18', 'purposes-later.p6_v18', 'purposes-later.p9_v18', 'purposes-later.title_v18',
      'purposes.p18_v18', 'purposes.p19_v18', 'purposes.p1_v18', 'purposes.p26_v18', 'purposes.p27_v18', 'purposes.p28_v18', 'purposes.p31_v18',
      ...['p33', 'p34', 'p35', 'p36', 'p37', 'p38', 'p39', 'p40', 'p41', 'p42', 'p43'].map((p) => `purposes.${p}_v18`).sort(),
      'retention.action_plan_v18', 'retention.allocation_v18', 'retention.casework_v18', 'retention.history_v18', 'retention.organisation_v18', 'retention.reception_v18', 'retention.recovery_open_v18',
      'retention.recovery_v18', 'retention.sentry_v18', 'retention.support_v18', 'retention.tickets_v18', 'retention.waitlist_v18', 'sensitive.p1_v18', 'sensitive.title_v18', 'status.p1_v18',
      'transfers.hds_v18', 'transfers.providers_v18'].sort());
    expect(sec(v18, 'purposes-later').proposed).toBe(false);
    expect(v18.sections.filter((/** @type {any} */ s) => s.proposed)).toEqual([]);
    // D-02: the Mon Parcours line keeps the v17 wording (only account erasures are replayed after a restore)
    expect(sec(v18, 'retention').items[16]).toBe(sec(v17, 'retention').items[16]);
  });
  it('cgu-professionnel v13 = v12 + § 3 four paragraphs, § 4 Outlook / allocation, § 5 adaptive functions; conditions-structures v10 = v9 + roles, commitments, HDS, operator', () => {
    expect(changed(p12, p13)).toEqual(['appointments.allocation_v13', 'appointments.outlook_v13', 'data.adaptive_v13', 'use.p1_v13', 'use.p2_v13', 'use.p3_v13', 'use.p4_v13']);
    expect(Object.keys(keysOf(p12)).filter((k) => !(k in keysOf(p13)))).toEqual(['appointments.p4_v10']);   // the Outlook paragraph replaced
    expect(changed(s9, s10)).toEqual(['commitments.i10_v10', 'commitments.i11_v10', 'commitments.i6_v10', 'commitments.i7_v10', 'commitments.i8_v10', 'commitments.i9_v10',
      'operatorCommitments.p1_v10', 'roles.p1_v10', 'roles.p2_v10', 'roles.p3_v10', 'roles.p4_v10', 'sensitive.p1_v10', 'sensitive.p2_v10']);
  });
});

describe('CR-01 — the texts say what the product does', () => {
  const t18 = L.draftTextKeys(v18).map(([, t]) => t).join('\n');
  it('closed functions are described « lorsque … ouvert(e) »; no unresolved variable, no stale marker', () => {
    for (const p of ['P33', 'P34', 'P35', 'P37', 'P38', 'P39', 'P40', 'P41', 'P42']) expect(sec(v18, 'purposes').items.find((/** @type {string} */ x) => x.startsWith(`${p} —`)), p).toMatch(/\(lorsque (cette fonction est ouverte|ces fonctions sont ouvertes)\)/);
    expect(sec(v18, 'purposes').items.find((/** @type {string} */ x) => x.startsWith('P36 —'))).toMatch(/lorsque le formulaire correspondant est disponible/);
    expect(sec(v18, 'purposes').items.find((/** @type {string} */ x) => x.startsWith('P43 —'))).toMatch(/lorsqu'elle est activée/);
    expect(L.LEGAL_DRAFTS_V18_SCALINGO).toContain('qui relèvent du périmètre HDS, lorsque ces fonctions sont ouvertes.');
    expect(L.LEGAL_DRAFTS_CR01_PRO_ADAPTIVE).toMatch(/^Lorsqu’elles sont ouvertes, /);
    const all = [t18, ...L.draftTextKeys(p13).map(([, t]) => t), ...L.draftTextKeys(s10).map(([, t]) => t)].join('\n');
    expect([...new Set(all.match(/\{\{\w+\}\}/g))].sort()).toEqual(['{{contact}}', '{{controller}}', '{{operator}}']);
    expect(all).not.toMatch(/IDENTITE|NEON_FENETRE|tableau des prestataires|à approuver|à confirmer par CR|proposée, à approuver|\[À COMPLÉTER/);
  });
  it('D-01 Neon: the verified criterion, not a template variable; D-03 attachments: health documents are not offered; D-06 transfers on request', () => {
    expect(L.LEGAL_DRAFTS_V18_R_HISTORY).toContain('pendant la fenêtre de restauration effectivement configurée, 7 jours au plus avec la formule de Neon que nous utilisons.');
    expect(readFileSync('src/config/legal-drafts.js', 'utf8')).toContain('https://neon.com/docs/introduction/plans');
    expect(L.LEGAL_DRAFTS_V18_P31).toContain("N'y joignez pas de document qui contient des informations sur votre santé : cette possibilité n'est pas proposée à ce jour.");
    expect(readFileSync('src/components/HealthDocumentNotice.jsx', 'utf8')).toContain('N’envoyez pas de document médical');
    expect(L.LEGAL_DRAFTS_V18_T_PROVIDERS).toContain('vous sont communiqués sur demande à {{contact}}');
    expect(L.LEGAL_DRAFTS_V18_MICROSOFT).toContain('Calendars.ReadBasic');
    expect(readFileSync('api/_services/calendar-outlook.js', 'utf8')).toContain("'openid profile email offline_access Calendars.ReadBasic'");
  });
  it('§ 4: every CR-01 duration equals the retention policy and the code', () => {
    const D = RETENTION_POLICY.durations;
    expect(L.LEGAL_DRAFTS_V18_R_RECOVERY).toMatch(/12 mois après la décision/); expect(policyDays(RETENTION_POLICY, 'OWNERSHIP_RECOVERY_DECIDED_DAYS')).toBe(365);
    expect(L.LEGAL_DRAFTS_V18_R_RECOVERY_OPEN).toMatch(/expirant après 30 jours.*demande décidée, 12 mois/); expect(RECOVERY_OPEN_CASE_DAYS_AFTER_HOLD).toBe(30); expect(RECOVERY_HOLD_HOURS.default).toBe(72);
    expect(L.LEGAL_DRAFTS_V18_R_WAITLIST).toMatch(/effacée 90 jours après sa clôture; une demande ouverte sans suite expire au plus tard après 60 jours/);
    expect([policyDays(RETENTION_POLICY, 'WAITLIST_ENTRY_ENDED_DAYS'), WAITLIST_ENTRY_DAYS]).toEqual([90, 60]);
    expect(L.LEGAL_DRAFTS_V18_R_ALLOCATION).toMatch(/365 jours pour les rendez-vous confirmés et 90 jours pour les demandes closes/);
    expect([policyDays(RETENTION_POLICY, 'APPOINTMENT_CONFIRMED_DAYS'), policyDays(RETENTION_POLICY, 'APPOINTMENT_UNCONFIRMED_DAYS'), policyDays(RETENTION_POLICY, 'APPOINTMENT_ALLOCATION_RECORD_DAYS')]).toEqual([365, 90, 365]);
    expect(L.LEGAL_DRAFTS_V18_R_TICKETS).toMatch(/^Support ordinaire et réclamations : 12 mois après la clôture définitive/);
    expect([policyDays(RETENTION_POLICY, 'SUPPORT_TICKET_THREAD_DAYS'), policyDays(RETENTION_POLICY, 'SUPPORT_REQUEST_DAYS')]).toEqual([365, 365]);
    expect(L.LEGAL_DRAFTS_V18_R_PLAN).toMatch(/^Plan d'action : 24 mois après la clôture/); expect(policyDays(RETENTION_POLICY, 'PARCOURS_CLOSED_STEP_DAYS')).toBe(730);
    expect(L.LEGAL_DRAFTS_V18_R_RECEPTION).toMatch(/compteurs de fréquentation 400 jours; code à usage unique 15 minutes/); expect([RECEPTION_DAYS, CODE_MINUTES]).toEqual([400, 15]);
    expect(L.LEGAL_DRAFTS_V18_R_RECEPTION).toMatch(/inscription 30 jours; page et éléments de gestion nécessaires 12 mois/);
    expect([policyDays(RETENTION_POLICY, 'EVENT_REGISTRATION_AFTER_END_DAYS'), policyDays(RETENTION_POLICY, 'ACADEMY_EVENT_ENDED_DAYS'), policyDays(RETENTION_POLICY, 'EVENT_NEED_AFTER_END_DAYS')]).toEqual([30, 365, 1]);
    for (const k of ['OWNERSHIP_RECOVERY_DECIDED_DAYS', 'WAITLIST_ENTRY_ENDED_DAYS', 'APPOINTMENT_ALLOCATION_RECORD_DAYS', 'SUPPORT_TICKET_THREAD_DAYS']) {
      expect(D[k].decidedOn, k).toBe('2026-12-01'); expect(D[k].pendingApproval, k).toBeUndefined();
    }
    // no duration is invented for what CR-01 leaves to annex 2C (B5d proof archive, case follow-up): the notice names the rule, not a figure
    expect(L.LEGAL_DRAFTS_V18_R_CASEWORK).toMatch(/aucune durée uniforme ne remplace une règle sectorielle/);
    expect(Object.keys(D).some((k) => /ACKNOWLEDG|CASE_NOTE|PROOF_ARCHIVE/.test(k))).toBe(false);
  });
});

describe('CR-01 — retention policy and purge steps', () => {
  it('a new approved version; four decided steps, none approved (each needs its dry run read and a verified backup)', () => {
    // P8-SEL (owner 02/12/2026): cr01-2026-12-01-a7-365d (which superseded g14-r3-2026-11-24-a7-365d) was never deployed — d0212 supersedes it, CR-01 decisions unchanged
    expect(RETENTION_POLICY).toMatchObject({ version: 'd0212-2026-12-02-a7-365d', approvedPolicyVersion: 'd0212-2026-12-02-a7-365d', supersedes: 'cr01-2026-12-01-a7-365d' });
    expect([...CR01_DECIDED_STEP_IDS]).toEqual(['ownershipRecoveryCasesDeleted', 'waitlistEntriesEndedDeleted', 'appointmentAllocationRecordsDeleted', 'receptionCountersPruned']);
    for (const id of CR01_DECIDED_STEP_IDS) { expect(RETENTION_POLICY.decidedSteps[id]?.decidedOn, id).toBe('2026-12-01'); expect(RETENTION_POLICY.approvedSteps[id], id).toBeUndefined(); }
  });
  it('the two new steps: closed entries only after 90 days; allocation records only once the appointment is anonymised; holds and protected persons kept', async () => {
    const { PURGE_STEPS } = await import('../../api/_handlers/cron/gdpr-purge.js');
    const { PgDialect } = await import('drizzle-orm/pg-core');
    const dialect = new PgDialect();
    const ctx = { cutoff: () => new Date('2026-01-01T00:00:00Z'), guestSchema: { guestBooking: false }, now: new Date('2026-12-01T00:00:00Z') };
    /** @type {string[]} */ const seen = [];
    const db = { execute: async (/** @type {any} */ q) => { seen.push(dialect.sqlToQuery(q).sql); return { rows: [{ n: 0 }], rowCount: 0 }; } };
    for (const id of ['waitlistEntriesEndedDeleted', 'appointmentAllocationRecordsDeleted']) {
      const step = /** @type {any} */ (PURGE_STEPS.find((s) => s.id === id));
      expect(step, id).toBeTruthy(); expect(step.kind).toBe('delete');
      expect(stepApprovalProblem(RETENTION_POLICY, step), id).toBe('STEP_NOT_APPROVED_IN_POLICY');
      seen.length = 0; await step.count(db, ctx); await step.run(db, ctx);
      expect(seen.join('\n'), id).toMatch(/"LegalHold" h WHERE h.status = 'ACTIVE'/);
      expect(seen.join('\n'), id).toMatch(/"DSRRequest"/);
    }
    const w = /** @type {any} */ (PURGE_STEPS.find((s) => s.id === 'waitlistEntriesEndedDeleted'));
    seen.length = 0; await w.run(db, ctx);
    expect(seen[0]).toMatch(/DELETE FROM "ServiceWaitlistEntry" w WHERE w.status IN \('ACCEPTED', 'DECLINED', 'EXPIRED', 'CANCELLED'\) AND w."closedAt" IS NOT NULL/);
    const a = /** @type {any} */ (PURGE_STEPS.find((s) => s.id === 'appointmentAllocationRecordsDeleted'));
    expect(a.dependsOn).toEqual(['anonymisedAppointmentsCount']);
    seen.length = 0; await a.run(db, ctx);
    expect(seen.map((s) => s.split(' WHERE')[0])).toEqual(['DELETE FROM "AppointmentRequestAction" l', 'DELETE FROM "AppointmentAllocation" l']);
    expect(seen[1]).toMatch(/NOT \("ProAppointment"."beneficiaryName" IS DISTINCT FROM/);   // only an anonymised appointment
  });
});

describe('CR-01 B5e-1 (D-13) — reception counters pruned by the daily purge', () => {
  it('RECEPTION_COUNTER_DAYS = 400 = reception.js RETENTION_DAYS, decided 01/12/2026, not approved; the step is a redact on Structure, held structures kept', async () => {
    const { PURGE_STEPS, receptionCutoffDay } = await import('../../api/_handlers/cron/gdpr-purge.js');
    const { PgDialect } = await import('drizzle-orm/pg-core');
    expect(policyDays(RETENTION_POLICY, 'RECEPTION_COUNTER_DAYS')).toBe(400); expect(RECEPTION_DAYS).toBe(400);
    expect(RETENTION_POLICY.durations.RECEPTION_COUNTER_DAYS).toMatchObject({ decidedOn: '2026-12-01' });
    const step = /** @type {any} */ (PURGE_STEPS.find((s) => s.id === 'receptionCountersPruned'));
    expect(step).toMatchObject({ kind: 'redact', table: 'Structure', durationKey: 'RECEPTION_COUNTER_DAYS', tables: ['Structure', 'LegalHold'] });
    expect(stepApprovalProblem(RETENTION_POLICY, step)).toBe('STEP_NOT_APPROVED_IN_POLICY');
    const mk = (/** @type {string} */ iso) => { const now = new Date(iso); return { now, cutoff: (/** @type {string} */ k) => new Date(now.getTime() - policyDays(RETENTION_POLICY, k) * 86_400_000) }; };
    // the first KEPT day = today (Paris) − 400 calendar days: the write path drops daysBetween(day, today) > 400
    expect(receptionCutoffDay(/** @type {any} */ (mk('2026-12-01T03:00:00Z')))).toBe('2025-10-27');
    expect(receptionCutoffDay(/** @type {any} */ (mk('2026-11-30T23:30:00Z')))).toBe('2025-10-27');   // already 1 December in Paris
    expect(receptionCutoffDay(/** @type {any} */ (mk('2026-07-01T22:30:00Z')))).toBe('2025-05-28');   // summer time: Paris 2 July, the DST shift never moves the day
    const { bumpCounts } = await import('../../api/_services/reception.js');
    const kept = bumpCounts({ '2025-10-26': { _: { 'AN:RECEPTION_DESK:OTHER': 1 } }, '2025-10-27': { _: { 'AN:RECEPTION_DESK:OTHER': 1 } } }, { day: '2026-12-01', key: 'AN:RECEPTION_DESK:OTHER', n: 1 }, '2026-12-01').counts;
    expect(Object.keys(kept).sort()).toEqual(['2025-10-27', '2026-12-01']);   // same boundary on the write path
    const dialect = new PgDialect(); /** @type {string[]} */ const seen = [];
    const db = { execute: async (/** @type {any} */ q) => { seen.push(dialect.sqlToQuery(q).sql); return { rows: [{ n: 0 }] }; } };
    const ctx = /** @type {any} */ (mk('2026-12-01T03:00:00Z'));
    await step.count(db, ctx); await step.run(db, ctx);
    for (const q of seen) { expect(q).toMatch(/"LegalHold" h WHERE h.status = 'ACTIVE' AND h."recordId" IN \(s.id\)/); expect(q).toMatch(/k.day < \$\d+/); }
    expect(seen[1]).toMatch(/UPDATE "Structure" s SET settings_json = jsonb_set\(s.settings_json, '\{receptionCounts\}'/);
    expect(seen[1]).not.toMatch(/DELETE/);
  });
});

describe('CR-01 — product fixes', () => {
  it('C1: a member without a display name is labelled « Membre xxxx », never by the sign-in address', () => {
    const src = readFileSync('api/_services/rdv-allocation.js', 'utf8');
    expect(src.match(/NEUTRAL_MEMBER_LABEL_SQL\}\) AS label/g)).toHaveLength(2);
    expect(src).not.toMatch(/u\.email\) AS label|sql`u\.email`/);
  });
  it('B1: an open recovery case expires 30 days after its hold, as a system decision; the 72 h hold is unchanged', () => {
    const src = readFileSync('api/_services/privacy-console.js', 'utf8');
    expect(src).toContain("export const RECOVERY_EXPIRY_DECIDER = 'system-recovery-expiry';");
    expect(src.match(/await expireStaleRecoveryCases\((db|tx)\);/g)).toHaveLength(3);
    expect(src).toContain('make_interval(days => ${RECOVERY_OPEN_CASE_DAYS_AFTER_HOLD}) <= NOW()');
  });
});

describe('CR-01 — release preflight: the R11 capabilities need the CR-01 texts', () => {
  const get = (/** @type {Record<string, string>} */ e) => (/** @type {string} */ k) => String(e[k] ?? '').trim();
  const base = { ADA_CAPABILITY_ENFORCEMENT: '1' };
  it('nothing open: no line; an R11 capability open under the R10 texts: FAIL naming the missing versions; with v18 / v13 / v10: PASS', () => {
    expect(r11LegalChecks(base, { get: get(base) })).toEqual([]);
    expect(Object.keys(R11_LEGAL_TEXTS)).toHaveLength(10);
    const r10 = 'cgu-citoyen@v14-2026-11-24,notice-confidentialite@v17-2026-12-01,cgu-professionnel@v12-2026-11-25,conditions-structures@v9-2026-11-23';
    const plan = { ...base, ADA_CAPABILITIES_OPEN: 'citizen.action_plan', VITE_LEGAL_DOCS_APPROVED_VERSION: r10 };
    const r = r11LegalChecks(plan, { get: get(plan) });
    expect(r).toEqual([['legal.cr01_texts', 'FAIL', expect.stringMatching(/citizen\.action_plan open but .*notice-confidentialite@v18-2026-12-01 \(or later\)/)]]);
    expect(r[0][2]).not.toMatch(/cgu-professionnel|conditions-structures/);
    const ok = { ...plan, VITE_LEGAL_DOCS_APPROVED_VERSION: `${r10},notice-confidentialite@v18-2026-12-01` };
    expect(r11LegalChecks(ok, { get: get(ok) })[0][1]).toBe('PASS');
  });
});

describe('CR-01 — translations (AI-drafted; French canonical)', () => {
  const fr = Object.fromEntries([...L.LEGAL_DRAFT_DOCUMENTS_V18_NOTICE, ...L.LEGAL_DRAFT_DOCUMENTS_PRO_V13, ...L.LEGAL_DRAFT_DOCUMENTS_STRUCTURES_V10]
    .flatMap((d) => L.draftTextKeys(d).map(([k, t]) => [`${d.key}.${k}`, t])));
  for (const t of L.LEGAL_DRAFTS_CR01_OTHER_TEXTS) for (const [k, v] of Object.entries(t.texts)) fr[`cr01.${t.id}.${k}`] = v;
  const vars = (/** @type {string} */ s) => (s.match(/\{\{\w+\}\}/g) || []).sort();
  it('every French passage has its translation in the five languages, with the same template variables', () => {
    for (const l of LANGS) {
      const j = loc(l);
      for (const [k, t] of Object.entries(fr)) { expect(typeof j[k], `${l} ${k}`).toBe('string'); expect(j[k].length, `${l} ${k}`).toBeGreaterThan(t.length / 4); expect(vars(j[k]), `${l} ${k}`).toEqual(vars(t)); }
      for (const k of ['privacyNotice.retention.waitlist_v18', 'privacyNotice.retention.reception_v18', 'privacyNotice.retention.recovery_open_v18', 'privacyNotice.retention.history_v18']) {
        const nums = (/** @type {string} */ s) => (s.match(/\d+/g) || []).filter((n) => !['6', '1', '9', '2'].includes(n)).sort();
        expect(nums(j[k]), `${l} ${k}`).toEqual(nums(fr[k]));
      }
    }
  });
});

describe('CR-01 — the other texts of file 06', () => {
  it('approved, versioned, each with conditions; the consent versions in the HDS format; nothing rendered by default', () => {
    expect(L.LEGAL_DRAFTS_CR01_OTHER_TEXTS.map((t) => `${t.id}@${t.version}`)).toEqual(['mentions-legales-cr01@v1-2026-12-01', 'partage-dossier@v2-2026-12-01', 'coffre-sante@v2-2026-12-01',
      'accuse-reception@v1-2026-12-01', 'reclamations-recours@v1-2026-12-01', 'sources-corrections@v1-2026-12-01', 'charte-confidentialite-pro@v1-2026-12-01', 'cgu-citoyen-mineurs-commerce@proposal-2026-12-01']);
    for (const t of L.LEGAL_DRAFTS_CR01_OTHER_TEXTS) { expect(t.status, t.id).toBe(L.LEGAL_DRAFTS_CR01_STATUS); expect(t.conditions.length, t.id).toBeGreaterThan(0); }
    for (const v of [L.SHARE_CONSENT_VERSION_CR01, L.HEALTH_CONSENT_VERSION_CR01]) expect(v).toMatch(/^[a-z0-9-]+@v[0-9][A-Za-z0-9.-]{0,40}$/);
    // B4: no private address or telephone; the publisher's details stay a variable the owner resolves; Scalingo's registered office is the verified one
    const ml = /** @type {any} */ (L.cr01Text('mentions-legales-cr01'));
    expect(ml.texts.ml_publisher).toContain('{{publisherAddressAndPhone}}');
    expect(ml.texts.ml_hosting).toContain('Scalingo SAS, 13 rue Jacques Peirotes, 67000 Strasbourg, France, {{hdsHostPhone}}');
    expect(ml.conditions.join(' ')).toMatch(/Scalingo publishes NO telephone/);
    // the active consent texts are unchanged (v1): v2 needs the product changes named in its conditions and the HDS service's own setting
    expect([L.SHARE_CONSENT_VERSION_PROPOSED, L.HEALTH_CONSENT_VERSION_PROPOSED]).toEqual(['partage-dossier@v1-2026-11-24', 'coffre-sante@v1-2026-11-24']);
  });
});

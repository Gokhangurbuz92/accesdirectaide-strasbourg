// @vitest-environment node
/**
 * R13 (10/12/2026) — notice v23 (NOTICE_V23_DELTA_FR.md v1.1): a version token the opening script can approve, never in force by itself; the passages of
 * the delta in French and five translations; the retention lines say « pas encore activé » exactly while their purge step is not approved.
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import * as L from '../../src/config/legal-drafts.js';

const { RETENTION_POLICY } = await import('../../api/_services/retention-policy.js');
const { PURGE_STEPS } = await import('../../api/_handlers/cron/gdpr-purge.js');
const N23 = Object.fromEntries(L.draftTextKeys(L.LEGAL_DRAFT_DOCUMENTS_V23_NOTICE[0]));
const LANGS = ['en', 'tr', 'ar', 'de', 'uk'];
const tr = (l) => JSON.parse(readFileSync(`src/i18n/locales/${l}/legaldraft.json`, 'utf8'));
const TOKEN = 'notice-confidentialite@v23-2026-12-10';
const NEW_KEYS = ['purposes.p17_v23', 'purposes.p19_v23', 'purposes.p45_v23', 'purposes.p46_v23', 'purposes.p47_v23', 'purposes.p36_recovery_v23',
  'retention.parcours_reminders_v23', 'retention.not_open_v23', 'processors.i4_v23', 'transfers.cloudflare_v23'];

describe('notice v23 (R13, proposed)', () => {
  it('is the newest notice version and an approvable token; v22 stays approvable and v23 is never in force without its token', () => {
    expect(L.LEGAL_DRAFTS_V23_NOTICE).toBe('v23-2026-12-10');
    expect(L.latestDraftVersionOf('notice-confidentialite')).toBe('v23-2026-12-10');
    expect(L.knownApprovalToken(TOKEN)).toBe(true);
    expect(L.approvedVersionOf('notice-confidentialite', 'notice-confidentialite@v22-2026-12-08')).toBe('v22-2026-12-08');
    expect(L.approvedVersionOf('notice-confidentialite', TOKEN)).toBe('v23-2026-12-10');
    expect(L.approvedVersionOf('notice-confidentialite', undefined)).toBe(null);
  });

  it('carries the delta passages (A1–A3, B1–B2, C1–C3, E1–E2, F1–F2, I1) and leaves out D, G1 and H1', () => {
    for (const k of NEW_KEYS) expect(N23[k], k).toBeTruthy();
    expect(N23['purposes.p17_v23']).toMatch(/7 jours puis 1 jour avant l'échéance/);
    expect(N23['purposes.p17_v23']).toMatch(/Aucun rappel n'est envoyé par SMS\./);
    expect(N23['purposes.p17_v23']).not.toMatch(/jamais par e-mail ni par SMS pour le moment/);
    expect(N23['purposes.p19_v23']).toMatch(/utiliser mon plan/);
    expect(N23['processors.i4_v23']).toMatch(/avis du compte, rappels d'échéance de Mon Parcours que vous avez acceptés, avis avant l'effacement de vos favoris,/);
    expect(N23['transfers.cloudflare_v23']).toMatch(/un transfert vers les États-Unis doit être présumé\.$/);
    expect(N23['retention.not_open_v23']).not.toMatch(/historique de consultation|favoris/);
    for (const k of ['purposes.p45_v23', 'purposes.p46_v23']) expect(N23[k]).toMatch(/lorsque cette fonction est ouverte/);
    expect(N23['purposes.p47_v23']).toMatch(/lorsqu'elle est activée/);
    const all = Object.values(N23).join('\n');
    expect(all).not.toMatch(/Partager sans compte|certificat HDS n° 38436\), et non dans la base générale|réservés aux personnes qui déclarent avoir 18 ans/);
    expect(L.LEGAL_DRAFT_DOCUMENTS.find((d) => d.id === 'notice-confidentialite')?.version).toBe('v23-2026-12-10');
  });

  it('the retention lines follow RETENTION_POLICY.approvedSteps: « pas encore activé » exactly for the pending steps, every one a real purge step', () => {
    const steps = new Set(PURGE_STEPS.map((s) => s.id));
    for (const id of L.LEGAL_DRAFTS_V23_PENDING_STEPS) {
      expect(steps.has(id), id).toBe(true);
      expect(Object.keys(RETENTION_POLICY.approvedSteps), id).not.toContain(id);
    }
    const line = { favoritesInactiveDeleted: L.LEGAL_DRAFTS_V23_R_FAVORITES, historyEntriesExpiredDeleted: L.LEGAL_DRAFTS_V23_R_HISTORY, audienceCountersDeleted: L.LEGAL_DRAFTS_V23_R_AUDIENCE };
    for (const [id, [text, key]] of Object.entries(line)) {
      const pending = L.LEGAL_DRAFTS_V23_PENDING_STEPS.includes(id);
      expect(/pas encore activé/.test(text), id).toBe(pending);
      expect(key.includes('_pending_'), id).toBe(pending);
      expect(N23[`retention.${key}`]).toBe(text);
    }
  });

  it('every v23 key has a translation in the five languages (machine-drafted, French canonical)', () => {
    const keys = [...NEW_KEYS, `retention.${L.LEGAL_DRAFTS_V23_R_FAVORITES[1]}`, `retention.${L.LEGAL_DRAFTS_V23_R_HISTORY[1]}`, `retention.${L.LEGAL_DRAFTS_V23_R_AUDIENCE[1]}`,
      'retention.favorites_v23', 'retention.history_consult_v23', 'retention.audience_v23'];
    for (const l of LANGS) {
      const t = tr(l);
      for (const k of keys) expect(t[`privacyNotice.${k}`], `${l} ${k}`).toBeTruthy();
      expect(t['privacyNotice.purposes.p17_v23']).not.toBe(t['privacyNotice.purposes.p17_v10']);
      expect(t['privacyNotice.purposes.p17_v23']).toMatch(/Telegram/);
      expect(t['privacyNotice.purposes.p47_v23']).toMatch(/5/);
    }
  });
});

/**
 * R11-X §7.5 / §7.6 — pure rules of api/_services/case-review.js: closed item list, allow-listed minimisation (never a note, a sealed column or a
 * document body), participant and supervisor eligibility (a role never opens the case), the purpose encoding, pack sealing under its own context, and the
 * task types the generic task routes refuse. The database behaviour is in tests/integration/r11x-case-review-db.test.js.
 */
import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import {
  ITEM_KINDS, MEETING_PURPOSES, NEVER_SHARED, ACTION_TYPES, minimiseItem, openPack, parseItemRef, participantEligible, plainText, purposeOf, purposeRef, sealPack, supervisorEligible,
} from '../../api/_services/case-review.js';
import { MANAGER_TASK_TYPES, REVIEW_TASK_TYPES, TASK_TYPES } from '../../api/_services/casework-tasks.js';

const NOW = new Date('2026-12-01T10:00:00Z');
const CANARY = 'SECRET-NOTE-CANARY';

describe('item references', () => {
  it('accepts only the closed list of kinds; a note, a vault file or a document body is never selectable', () => {
    expect(parseItemRef('goal:abc-123')).toEqual({ kind: 'goal', id: 'abc-123' });
    for (const k of NEVER_SHARED) expect(parseItemRef(`${k}:abc-123`)).toBeNull();
    expect(parseItemRef('note:abc')).toBeNull();
    expect(parseItemRef('goal:../x')).toBeNull();
    expect(parseItemRef('goal:')).toBeNull();
    expect(ITEM_KINDS).not.toContain('note');
  });
});

describe('minimisation (allow-list per kind)', () => {
  const row = { id: 'r1', goalKey: 'g1', version: 2, domainCode: 'logement', status: 'ACTIVE', dueAt: NOW, createdAt: NOW, updatedAt: NOW, labelSealed: `v2:${CANARY}`,
    citizenCommentSealed: `v2:${CANARY}`, detailSealed: `v2:${CANARY}`, summarySealed: `v2:${CANARY}`, bodyEncrypted: CANARY, bodyStorageKey: CANARY, taskTypeCode: 'FOLLOW_UP', priority: 'NORMAL',
    occurredAt: NOW, channel: 'PHONE', purposeCode: 'HOUSING', attendance: 'HELD', durationMinutes: 20, visibility: 'INTERNAL', sourceRef: 'aide:x1', dimension: 'APPLICATION', valueCode: 'SUBMITTED',
    observedAt: NOW, kind: 'ONGOING', openedAt: NOW, closedAt: null, closureReasonCode: null, documentTypeCode: 'RAPPORT_SOCIAL', versionNumber: 1, finalisedAt: NOW, contentSha256: CANARY, authorProUserId: 'u1' };
  it('never carries a sealed column, a body, a hash or an author of the source row', () => {
    for (const k of ITEM_KINDS) {
      const out = minimiseItem(k, row, k === 'goal' ? 'Libellé' : null);
      expect(out, k).not.toBeNull();
      expect(JSON.stringify(out), k).not.toContain(CANARY);
      expect(Object.keys(out).some((x) => /Sealed|Encrypted|Storage|sha|author/i.test(x)), k).toBe(false);
      expect(out.source.ref, k).toMatch(/^[a-z_]+:/);
    }
  });
  it('a contact carries its summary ONLY as the explicit contact_summary item; a document is a reference only', () => {
    expect(minimiseItem('contact', row, 'résumé')).not.toHaveProperty('summary');
    expect(minimiseItem('contact_summary', row, 'résumé').summary).toBe('résumé');
    expect(minimiseItem('document', row)).toMatchObject({ referenceOnly: true });
    expect(minimiseItem('document', row)).not.toHaveProperty('body');
    expect(minimiseItem('note', row)).toBeNull();
  });
});

describe('eligibility: a role never opens the case', () => {
  const base = { sameStructure: true, active: true, role: 'PRO' };
  it('participants: same structure, active, and case access / team membership — never a function alone (AUD-122)', () => {
    expect(participantEligible({ ...base, canOpenCase: true })).toEqual({ ok: true, reason: 'CASE_ACCESS' });
    expect(participantEligible({ ...base, confirmedFunction: true })).toEqual({ ok: false, reason: 'NO_LEGITIMATE_ROLE' });   // AUD-122: a function never grants
    expect(participantEligible({ ...base, unitMember: true })).toEqual({ ok: true, reason: 'TEAM_MEMBER' });
    expect(participantEligible({ ...base })).toEqual({ ok: false, reason: 'NO_LEGITIMATE_ROLE' });
    expect(participantEligible({ ...base, sameStructure: false, canOpenCase: true }).ok).toBe(false);
    expect(participantEligible({ ...base, active: false, canOpenCase: true }).ok).toBe(false);
    expect(participantEligible({ ...base, role: 'INSTITUTION', canOpenCase: true }).ok).toBe(false);
    expect(participantEligible(null).ok).toBe(false);
  });
  it('supervisors: administrator or current unit manager / coordinator — never a function alone (AUD-122)', () => {
    expect(supervisorEligible({ ...base, role: 'STRUCTURE_ADMIN' }).reason).toBe('ADMINISTRATOR');
    expect(supervisorEligible({ ...base, unitRoles: ['MANAGER'] }).reason).toBe('UNIT_ROLE');
    expect(supervisorEligible({ ...base, unitRoles: ['MEMBER'] }).ok).toBe(false);
    expect(supervisorEligible({ ...base, functions: ['encadrement.chef_service'] })).toEqual({ ok: false, reason: 'NOT_A_SUPERVISOR' });   // AUD-122
    expect(supervisorEligible({ ...base, functions: ['resp.gestion_equipe'] }).ok).toBe(false);
    expect(supervisorEligible({ ...base, unitRoles: ['COORDINATOR'], functions: ['social.cesf'] }).reason).toBe('UNIT_ROLE');
    expect(supervisorEligible({ ...base, functions: ['social.cesf'] }).ok).toBe(false);
    expect(supervisorEligible({ ...base, sameStructure: false, role: 'STRUCTURE_ADMIN' }).ok).toBe(false);
  });
});

describe('codes, texts and sealing', () => {
  it('the purpose survives the evidence-ref CHECK (no underscore after the colon)', () => {
    for (const p of MEETING_PURPOSES) {
      expect(purposeRef(p)).toMatch(/^[a-z_]{2,32}:[A-Za-z0-9-]{1,64}$/);
      expect(purposeOf(purposeRef(p))).toBe(p);
    }
  });
  it('plain text: markup, control and bidi-override characters removed, bounded', () => {
    expect(plainText('<b>Relancer</b> \u202Ele bailleur\u0007', 100)).toBe('Relancer le bailleur');
    expect(plainText('x'.repeat(50), 10)).toHaveLength(10);
  });
  it('a pack opens only under its own context (never with the case or another meeting)', () => {
    const sealed = sealPack('meeting', 'm-1', { items: [], question: 'q' });
    expect(sealed.startsWith('v2:')).toBe(true);
    expect(openPack('meeting', 'm-1', sealed)).toEqual({ items: [], question: 'q' });
    expect(openPack('meeting', 'm-2', sealed)).toBeNull();
    expect(openPack('supervision', 'm-1', sealed)).toBeNull();
    expect(openPack('meeting', 'm-1', 'plain text')).toBeNull();
  });
});

describe('task types', () => {
  it('meeting, participation and supervision are not ordinary task types (the generic routes refuse them) and never actions', () => {
    for (const t of REVIEW_TASK_TYPES) { expect(TASK_TYPES).not.toContain(t); expect(ACTION_TYPES).not.toContain(t); }
    for (const t of MANAGER_TASK_TYPES) expect(ACTION_TYPES).not.toContain(t);
    expect(ACTION_TYPES).toContain('FOLLOW_UP');
  });
  it('key rotation re-wraps the packs under their own context', () => {
    const src = fs.readFileSync('api/_services/key-rotation.js', 'utf8');
    expect(src).toContain("r.taskTypeCode === 'SYNTHESIS_MEETING' ? `meeting:${r.id}`");
    expect(src).toContain("r.taskTypeCode === 'SUPERVISION_REQUEST' ? `supervision:${r.id}`");
  });
  it('the screen keeps nothing in browser storage', () => {
    const page = fs.readFileSync('src/pages/pro/CaseReview.jsx', 'utf8');
    expect(page).not.toMatch(/localStorage|sessionStorage|indexedDB/);
  });
});

// @vitest-environment jsdom
/**
 * R12.1 D1-§11B-13 — citizen-selected change sharing, bounded LAB prototype (src/lib/changeSharing.js, casework-citizen.js, ShareChangeBox):
 *   comprehension — the exact preview of what the organisation will see, an explicit confirmation before anything is sent;
 *   pressure / coercion — only the person can start it (no professional task type, no pro action; nothing records a « no »), optional wording;
 *   leakage — ONE organisation (one case), closed non-sensitive codes, no text; not in document prefill; never openable in Production / Preview;
 *   no forced repetition of trauma — no free-text field anywhere in the request or the screen.
 * The real-database checks (ownership, another person, another organisation, closed case, withdrawal) are in tests/integration/r121-citizen-sharing-db.test.js.
 */
import '@testing-library/jest-dom/vitest';
import { readFileSync } from 'node:fs';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { createElement as h } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../src/db/index.js', () => ({ db: new Proxy({}, { get() { throw new Error('database touched'); } }) }));

import { CHANGE_CODES, MAX_CHANGES, changeTaskType, readChanges } from '../../src/lib/changeSharing.js';
import ShareChangeBox from '../../src/components/casework/ShareChangeBox.jsx';

const { citizenShareChange } = await import('../../api/_services/casework-citizen.js');
const { TASK_TYPES } = await import('../../api/_services/casework-tasks.js');
const { CAPABILITIES, capabilityState } = await import('../../api/_utils/capabilities.js');
afterEach(cleanup);

describe('rules', () => {
  it('closed, non-sensitive codes; 1 to 3; confirmation required; nothing else accepted', () => {
    expect(CHANGE_CODES.join(' ')).not.toMatch(/HEALTH|SANTE|DISAB|HANDICAP|VIOLEN|JUSTICE|PENAL|RESIDEN|SEJOUR|CHILD|ENFANT|PREGNAN|RELIGI/);
    expect(readChanges({ changes: ['ADDRESS'], confirm: true })).toEqual({ ok: true, changes: ['ADDRESS'] });
    expect(readChanges({ changes: ['ADDRESS'] })).toEqual({ ok: false, code: 'PREVIEW_NOT_CONFIRMED' });
    expect(readChanges({ changes: [], confirm: true }).ok).toBe(false);
    expect(readChanges({ changes: ['ADDRESS', 'ADDRESS'], confirm: true }).ok).toBe(false);
    expect(readChanges({ changes: CHANGE_CODES.slice(0, MAX_CHANGES + 1), confirm: true }).ok).toBe(false);
    expect(readChanges({ changes: ['J’ai été hospitalisée'], confirm: true }).ok).toBe(false);
    for (const c of CHANGE_CODES) expect(changeTaskType(c)).toMatch(/^[A-Z][A-Z0-9_]{1,63}$/);
  });
  it('refused before any database access when not confirmed or not in the list', async () => {
    expect(await citizenShareChange('u1', 'c1', { changes: ['ADDRESS'] })).toMatchObject({ ok: false, status: 422, code: 'PREVIEW_NOT_CONFIRMED' });
    expect(await citizenShareChange('u1', 'c1', { changes: ['FREE TEXT'], confirm: true })).toMatchObject({ ok: false, status: 422, code: 'INVALID_CHANGES' });
  });
  it('no coercion path: a professional cannot create or ask for it (not a pro task type; no pro handler mentions it)', () => {
    for (const c of CHANGE_CODES) expect(TASK_TYPES).not.toContain(changeTaskType(c));
    const pro = ['api/_handlers/pro/cases.js', 'api/_handlers/pro/casework.js'].map((f) => { try { return readFileSync(f, 'utf8'); } catch { return ''; } }).join('');
    expect(pro).not.toMatch(/share_change|CITIZEN_CHANGE/);
    expect(readFileSync('api/_services/case-documents.js', 'utf8')).toMatch(/NOT LIKE 'CITIZEN_CHANGE_%'/);
  });
  it('LAB prototype: never openable by a switch (Production / Preview closed whatever is listed)', () => {
    expect(CAPABILITIES['citizen.change_sharing']).toMatchObject({ aipd: 'out', openable: false, requiresHds: false });
    for (const VERCEL_ENV of ['production', 'preview']) expect(capabilityState('citizen.change_sharing', { VERCEL_ENV, ADA_CAPABILITIES_OPEN: 'citizen.change_sharing' })).toEqual({ open: false, reason: 'NOT_OPENABLE' });
  });
});

describe('ShareChangeBox — comprehension before sending', () => {
  it('nothing is sent without the preview and its confirmation; the preview lists exactly the chosen changes; no text field', () => {
    const onSend = vi.fn();
    render(h(ShareChangeBox, { organization: 'Association Exemple', caseId: 'c1', shared: [], busy: false, onSend }));
    const box = screen.getByTestId('share-change');
    expect(box.querySelector('textarea, input[type="text"]')).toBeNull();
    expect(box.textContent).toMatch(/Ne rien signaler n’a aucune conséquence/);
    fireEvent.click(screen.getByTestId('share-change-ADDRESS'));
    fireEvent.click(screen.getByTestId('share-change-INCOME'));
    expect(screen.getByTestId('share-change-preview').textContent).toMatch(/Association Exemple verra, et rien d’autre/);
    expect(screen.getByTestId('share-change-preview').querySelectorAll('li')).toHaveLength(2);
    expect(screen.getByTestId('share-change-send')).toBeDisabled();
    fireEvent.click(screen.getByTestId('share-change-confirm'));
    fireEvent.click(screen.getByTestId('share-change-send'));
    expect(onSend).toHaveBeenCalledWith({ action: 'share_change', caseId: 'c1', changes: ['ADDRESS', 'INCOME'], confirm: true }, expect.any(String));
  });
  it('at most three; an open change can be withdrawn, a handled one cannot', () => {
    const onSend = vi.fn();
    render(h(ShareChangeBox, { organization: 'O', caseId: 'c1', shared: [{ id: 't1', code: 'ADDRESS', status: 'OPEN', at: '2026-12-01T10:00:00Z' }, { id: 't2', code: 'INCOME', status: 'IN_PROGRESS', at: '2026-12-01T10:00:00Z' }], busy: false, onSend }));
    for (const c of CHANGE_CODES.slice(0, 3)) fireEvent.click(screen.getByTestId(`share-change-${c}`));
    expect(screen.getByTestId(`share-change-${CHANGE_CODES[3]}`)).toBeDisabled();
    fireEvent.click(screen.getByTestId('share-change-withdraw-t1'));
    expect(onSend).toHaveBeenCalledWith({ action: 'withdraw_change', taskId: 't1' }, expect.any(String));
    expect(screen.queryByTestId('share-change-withdraw-t2')).toBeNull();
  });
});

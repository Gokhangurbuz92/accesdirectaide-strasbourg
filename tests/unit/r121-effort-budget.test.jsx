// @vitest-environment jsdom
/**
 * R12.1 D1-§11B-17 (GPT:O013) — administrative effort budget « Mon rythme », synthetic prototype (src/lib/effortBudget.js, EffortBudget.jsx):
 * user-chosen rhythm, chunked steps, EVERY official deadline shown with its date (urgent / overdue marked) whatever the chunk, adjustable order, human
 * help always offered; no diagnosis inference (no other input is kept, nothing is sent or stored), no sanction wording, no hidden deadline.
 */
import '@testing-library/jest-dom/vitest';
import { readFileSync } from 'node:fs';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { createElement as h } from 'react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';

const api = vi.hoisted(() => new Proxy({}, { get() { throw new Error('no request may be sent'); } }));
vi.mock('../../src/lib/citizenApi.js', () => ({ citizenApi: api }));
vi.mock('../../src/db/index.js', () => ({ db: new Proxy({}, { get() { throw new Error('database touched'); } }) }));

import { BUDGET_KEYS, effortPlan, moveStep, readBudget, URGENT_DAYS } from '../../src/lib/effortBudget.js';
import EffortBudget from '../../src/components/parcours/EffortBudget.jsx';

const TODAY = '2026-12-07';
// synthetic steps (no real person): four open (two with an official deadline, one overdue), one done
const ITEMS = [
  { id: 'a', title: 'Demande de logement social', stepType: 'X', status: 'TODO', followup: { priority: 'LOW' }, dueDate: '2027-03-01' },
  { id: 'b', title: 'Inscription France Travail', stepType: 'X', status: 'TODO', followup: { priority: 'HIGH' } },
  { id: 'c', title: 'Prime d’activité', stepType: 'X', status: 'TODO', dueDate: '2026-12-15' },
  { id: 'd', title: 'Chèque énergie', stepType: 'X', status: 'TODO', dueDate: '2026-12-01' },
  { id: 'e', title: 'Carte Vitale', stepType: 'X', status: 'CLOSED', dueDate: '2026-12-10' },
];
afterEach(cleanup);

describe('effortPlan — the budget the person chooses', () => {
  it('chunks the open steps by the chosen number, keeps the rest visible, and never drops a step', () => {
    for (const n of [1, 2, 3]) {
      const p = effortPlan(ITEMS, { perSession: n }, TODAY);
      expect(p.now).toHaveLength(n);
      expect([...p.now, ...p.later].map((i) => i.id).sort()).toEqual(['a', 'b', 'c', 'd']);
    }
  });
  it('lists EVERY official deadline of an open step with its date, whatever the chunk (urgent and overdue marked)', () => {
    const p = effortPlan(ITEMS, { perSession: 1, order: ['b'] }, TODAY);
    expect(p.now.map((i) => i.id)).toEqual(['b']);   // the chunk holds no dated step…
    expect(p.deadlines.map((d) => [d.id, d.date, d.urgent, d.overdue])).toEqual([['d', '2026-12-01', true, true], ['c', '2026-12-15', true, false], ['a', '2027-03-01', false, false]]);
    expect(URGENT_DAYS).toBe(14);
    expect(p.deadlines.find((d) => d.id === 'e')).toBeUndefined();   // a closed step has no pending deadline
  });
  it('the person’s order wins; moving is bounded; unknown keys (a reason, a health or capacity field) are never kept', () => {
    const base = effortPlan(ITEMS, {}, TODAY);
    const ids = [...base.now, ...base.later].map((i) => i.id);
    const moved = moveStep(ids, ids[2], -1);
    expect(effortPlan(ITEMS, { perSession: 3, order: moved }, TODAY).now.map((i) => i.id)).toEqual(moved.slice(0, 3));
    expect(moveStep(ids, ids[0], -1)).toEqual(ids);
    expect(Object.keys(readBudget({ perSession: 2, minutes: 10, reason: 'fatigue', disability: true, score: 3 }))).toEqual([...BUDGET_KEYS]);
    expect(readBudget({ perSession: 99, minutes: 7 })).toMatchObject({ perSession: 1, minutes: 20 });
  });
});

describe('EffortBudget — screen', () => {
  const typeLabel = (_c, f) => f;
  it('shows the chosen chunk, every deadline, the reorder buttons and human help; sends nothing', () => {
    render(h(MemoryRouter, null, h(EffortBudget, { items: ITEMS, typeLabel, today: TODAY })));
    const box = screen.getByTestId('effort-budget');
    expect(within(screen.getByTestId('effort-now')).getAllByTestId('effort-step')).toHaveLength(1);
    expect(screen.getAllByTestId('effort-deadline')).toHaveLength(3);
    expect(screen.getByTestId('effort-overdue')).toBeInTheDocument();
    fireEvent.change(screen.getByTestId('effort-per-session'), { target: { value: '3' } });
    expect(within(screen.getByTestId('effort-now')).getAllByTestId('effort-step')).toHaveLength(3);
    const first = within(screen.getByTestId('effort-now')).getAllByTestId('effort-step')[0].textContent;
    const second = within(screen.getByTestId('effort-now')).getAllByTestId('effort-step')[1];
    fireEvent.click(within(second).getAllByRole('button')[0]);
    expect(within(screen.getByTestId('effort-now')).getAllByTestId('effort-step')[1].textContent).toBe(first);
    expect(screen.getByTestId('effort-help')).toHaveAttribute('href', '/structures?type=france_services');
    expect(box.textContent).not.toMatch(/sanction|radiation|p[ée]nalit|suspendu|fatigu|handicap|diagnos/i);
  });
  it('the source never stores or sends the choice, and no wording threatens a sanction', () => {
    const src = readFileSync('src/components/parcours/EffortBudget.jsx', 'utf8') + readFileSync('src/lib/effortBudget.js', 'utf8').replace(/\/\*\*[\s\S]*?\*\//g, '');
    expect(src).not.toMatch(/localStorage|sessionStorage|citizenApi|fetch\(/);
    expect(src).not.toMatch(/sanction|radiation|pénalit/i);
  });
});

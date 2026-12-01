/**
 * R11 security audit AUD-109 — the AI path of the case documents (local model, LAB only, PURP-05 consent) receives FACTS only: never a narrative summary,
 * never the professional's free-text goal wording, never the person's display name. Synthetic data only; the database is never touched.
 */
import { describe, expect, it, vi } from 'vitest';

vi.mock('../../src/db/index.js', () => ({ db: new Proxy({}, { get() { throw new Error('database touched'); } }) }));
const { aiInputOf, AI_EXCLUDED_SOURCES } = await import('../../api/_services/case-documents.js');

const field = (key, source) => ({ key, type: 'prefill', source });
const body = {
  template: { sections: [{ fields: [field('structure', 'structure.name'), field('person', 'person.display'), field('goals', 'plan.goals'), field('summary', 'contacts.citizen'),
    field('internal', 'contacts.internal'), field('count', 'counts.appointments')] }] },
  answers: Object.fromEntries(['structure', 'person', 'goals', 'summary', 'internal', 'count'].map((k) => [k, { origin: 'PREFILL', state: 'VALUE', value: [`VALUE-${k}`] }])),
  excluded: [],
};

describe('AUD-109: AI input = facts only', () => {
  it('the goal wording, the display name and every narrative summary are left out; codes / counts / the organisation stay', () => {
    expect(AI_EXCLUDED_SOURCES).toEqual(expect.arrayContaining(['plan.goals', 'person.display']));
    const out = aiInputOf(body);
    expect(Object.keys(out.faits).sort()).toEqual(['count', 'structure']);
    for (const k of ['person', 'goals', 'summary', 'internal']) expect(JSON.stringify(out)).not.toContain(`VALUE-${k}`);
  });
});

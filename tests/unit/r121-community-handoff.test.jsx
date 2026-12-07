// @vitest-environment jsdom
/**
 * R12.1 D1-§11B-20 (GPT:O023) — community-to-professional hand-off within the Entraide scope: no false expert role (a note claiming a professional
 * role is refused, in every way it can be written), the community never reaches a dossier (the Entraide service reads only its own tables), never gives
 * an official decision, and the hand-off is a link to verified structures that the PERSON contacts herself — nothing passed on, the structure's
 * acceptance separate. Moderation, reports and blocks stay the existing X03 ones.
 */
import '@testing-library/jest-dom/vitest';
import { readFileSync } from 'node:fs';
import { cleanup, render, screen } from '@testing-library/react';
import { createElement as h } from 'react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../src/db/index.js', () => ({ db: new Proxy({}, { get() { throw new Error('database touched'); } }) }));
const { noteProblems, REASONS } = await import('../../api/_services/entraide.js');
const { problemLabel } = await import('../../src/lib/entraide.js');
const { ProfessionalHandoff } = await import('../../src/pages/CompteEntraide.jsx');
afterEach(cleanup);

describe('no false expert role', () => {
  it.each([
    'Je suis assistante sociale, je peux remplir votre dossier', 'Travailleur social à la retraite', 'Éducatrice spécialisée, je vous aide', 'Conseiller CAF, je connais vos droits',
    'agent de la préfecture', 'Avocate bénévole', 'juriste', 'Je suis médecin', 'infirmière', 'psychologue', 'expert en dossiers RSA', 'Lawyer here', 'mandataire judiciaire',
  ])('refused: %s', (note) => { expect(noteProblems(note)).toContain('EXPERT_ROLE_CLAIM'); });
  it.each(['Je peux vous accompagner au rendez-vous à la CAF mardi', 'On se retrouve à la médiathèque', 'Aide pour porter les cartons', ''])('accepted: %s', (note) => {
    expect(noteProblems(note)).not.toContain('EXPERT_ROLE_CLAIM');
  });
  it('the refusal is explained on screen', () => {
    expect(problemLabel('EXPERT_ROLE_CLAIM', (_k, f) => f)).toMatch(/rôle professionnel/);
  });
});

describe('the community never accesses dossiers nor decides', () => {
  it('the Entraide service touches only its own tables (no case, dossier, referral, vault or appointment table)', () => {
    const src = readFileSync('api/_services/entraide.js', 'utf8');
    const tables = [...src.matchAll(/(?:FROM|JOIN|INTO|UPDATE)\s+"(\w+)"/g)].map((m) => m[1]);
    expect(tables.length).toBeGreaterThan(5);
    for (const tname of new Set(tables)) expect(tname, tname).toMatch(/^(Entraide\w+|ConsentLog|CitizenUser|AuditLog|CommunityMember)$/);
  });
  it('reports and blocks exist for abuse (closed reasons), moderation stays the X03 one', () => {
    expect(REASONS).toEqual(expect.arrayContaining(['HARASSMENT', 'UNSAFE_BEHAVIOUR', 'INAPPROPRIATE_CONTENT', 'SENSITIVE_DATA']));
  });
});

describe('hand-off block', () => {
  it('links to verified structures the person contacts herself; passes nothing; the structure’s acceptance is separate', () => {
    render(h(MemoryRouter, null, h(ProfessionalHandoff)));
    const box = screen.getByTestId('entraide-handoff');
    expect(screen.getByTestId('entraide-handoff-directory')).toHaveAttribute('href', '/structures?type=france_services');
    expect(screen.getByTestId('entraide-handoff-start')).toHaveAttribute('href', '/par-ou-commencer');
    expect(box.textContent).toMatch(/ne voient aucun dossier/);
    expect(box.textContent).toMatch(/c’est elle qui décide/);
    expect(box.textContent).toMatch(/Signalez/);
  });
});

// @ts-nocheck
/**
 * R12.2-D — citizen needs study (docs/product/CITIZEN_NEEDS_GAP_STUDY_R122.md): the words a SYNTHETIC person of each persona types in « Ma situation »
 * (/situation, matched in the browser only) lead to the situation that holds the sourced fiches, démarches and places for that need. Each query below
 * missed before R12.2-D (or is a control that already matched); the keywords live in scripts/life-situations-build.py. Queries are invented examples,
 * not data about anyone.
 */
import { describe, expect, it } from 'vitest';
import { matchSituations } from '@/lib/lifeSituations';

/** [persona, typed text, expected situation id among the first three hits] */
const CASES = [
  ['no income', 'revenu de solidarité active', 'sans-ressources'],
  ['no income (ar)', 'ليس لدي دخل', 'sans-ressources'],
  ['family', 'nourrice', 'garde-enfant'],
  ['young 16–25', 'j ai 19 ans et pas de travail', 'jeune-sans-emploi'],
  ['young 16–25 (uk)', 'молодь робота', 'jeune-sans-emploi'],
  ['senior (ar)', 'والدتي مسنة', 'proche-age'],
  ['senior (de)', 'Pflegegrad', 'proche-age'],
  ['housing emergency', 'siao', 'sans-logement'],
  ['housing emergency', 'je vis dans un squat', 'sans-logement'],
  ['newcomer', 'ofii', 'apprendre-francais'],
  ['newcomer', 'cir', 'apprendre-francais'],
  ['newcomer (ar)', 'إقامة', 'titre-sejour'],
  ['health access', 'permanence d accès aux soins', 'sans-couverture-sante'],
  ['health access (uk)', 'немає медичного страхування', 'sans-couverture-sante'],
  ['low digital literacy', 'écrivain public', 'demarches-papiers'],
  // controls that already matched (must keep matching)
  ['no income', 'rsa', 'sans-ressources'],
  ['violence', 'mon mari me frappe', 'violences'],
  ['disability', 'mdph', 'handicap'],
  ['debt', 'surendettement', 'dettes'],
];

describe('R12.2-D persona words in « Ma situation »', () => {
  it.each(CASES)('%s: « %s » → %s', (_persona, text, id) => {
    expect(matchSituations(text, 3).map((h) => h.id)).toContain(id);
  });

  it('a danger situation still comes first when it matches', () => {
    expect(matchSituations('je dors dehors avec mon mari qui me frappe', 3)[0].danger).toBe(true);
  });
});

describe('R12.2-D « Quitter rapidement » from the keyboard', async () => {
  const { quickExitShortcut } = await import('../../src/lib/safety.js');
  const k = (key, timeStamp, repeat = false) => ({ key, timeStamp, repeat });
  it('Shift three times in a row leaves; slower presses, a held key or another key between do not', () => {
    let p = quickExitShortcut();
    expect([p(k('Shift', 0)), p(k('Shift', 300)), p(k('Shift', 600))]).toEqual([false, false, true]);
    p = quickExitShortcut();
    expect([p(k('Shift', 0)), p(k('Shift', 1500)), p(k('Shift', 3000))]).toEqual([false, false, false]);
    p = quickExitShortcut();
    expect([p(k('Shift', 0)), p(k('Shift', 100, true)), p(k('Shift', 200, true))]).toEqual([false, false, false]);
    p = quickExitShortcut();
    expect([p(k('Shift', 0)), p(k('A', 50)), p(k('Shift', 100)), p(k('Shift', 200))]).toEqual([false, false, false, false]);
  });
});

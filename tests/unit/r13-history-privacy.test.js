/** R13 (AIPD C11, condition E2; owner retention proposal 10/12/2026): a sensitive or identifying search never reaches the opt-in history — no text, no entry. */
import { describe, expect, it } from 'vitest';
import { searchKeepable, searchHistoryEntry } from '../../src/lib/historyPrivacy.js';
import { addHistory } from '../../api/_services/mon-espace.js';

describe('R13 — history privacy filter', () => {
  it('keeps ordinary searches, including a postal code', () => {
    for (const q of ['logement Strasbourg', 'aide au transport', 'allocations familiales', 'logement 67000', 'amenagement', 'bourse lycée', 'prime d’activité'])
      expect(searchKeepable(q), q).toBe(true);
  });
  it('drops special-category, violence, offence and identifier searches', () => {
    for (const q of ['AAH', 'demande MDPH', 'cancer du sein aide', 'Violences conjugales', 'titre de séjour', 'sortie de prison', 'santé mentale',
      'IVG Strasbourg', 'jean.dupont@mail.fr', '06 12 34 56 78', '1 85 05 67 482 123 45', 'mosquée', 'Handicapé travail'])
      expect(searchKeepable(q), q).toBe(false);
  });
  it('a dropped search leaves no entry at all (not even a generic one)', () => {
    expect(searchHistoryEntry('violences conjugales')).toBeNull();
    expect(searchHistoryEntry('06 12 34 56 78')).toBeNull();
    expect(searchHistoryEntry('logement Strasbourg')).toEqual({ kind: 'search', label: 'logement Strasbourg', ref: '/recherche?q=logement%20Strasbourg' });
    expect(searchHistoryEntry('  ')).toBeNull();
  });
  it('the server applies the same filter whatever the browser sends', async () => {
    const inserted = [];
    const db = {
      select: () => ({ from: () => ({ where: () => ({ limit: async () => [{ h: true }] }) }) }),
      insert: () => ({ values: async (v) => { inserted.push(v); } }),
      execute: async () => ({ rows: [] }),
    };
    const dropped = await addHistory('u1', { kind: 'search', label: 'aide MDPH enfant', ref: '/recherche?q=aide%20MDPH%20enfant' }, /** @type {any} */ (db));
    const kept = await addHistory('u1', { kind: 'search', label: 'logement Strasbourg', ref: '/recherche?q=logement%20Strasbourg' }, /** @type {any} */ (db));
    expect(dropped).toMatchObject({ ok: true, status: 202, recorded: false, reason: 'NOT_KEPT' });
    expect(kept).toMatchObject({ ok: true, status: 201, recorded: true });
    expect(inserted).toHaveLength(1);
    expect(inserted[0]).toMatchObject({ kind: 'search', label: 'logement Strasbourg' });
  });
});

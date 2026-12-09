/** R13 (AIPD C11, condition E2): a sensitive or identifying search never reaches the opt-in history as text. */
import { describe, expect, it } from 'vitest';
import { searchKeepable, searchHistoryEntry, GENERIC_SEARCH_LABEL } from '../../src/lib/historyPrivacy.js';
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
  it('a dropped search becomes a generic entry with no text and no query link', () => {
    expect(searchHistoryEntry('violences conjugales')).toEqual({ kind: 'search', label: GENERIC_SEARCH_LABEL, ref: '/recherche' });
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
    await addHistory('u1', { kind: 'search', label: 'aide MDPH enfant', ref: '/recherche?q=aide%20MDPH%20enfant' }, /** @type {any} */ (db));
    await addHistory('u1', { kind: 'search', label: 'logement Strasbourg', ref: '/recherche?q=logement%20Strasbourg' }, /** @type {any} */ (db));
    expect(inserted[0]).toMatchObject({ kind: 'search', label: GENERIC_SEARCH_LABEL, ref: '/recherche' });
    expect(inserted[1]).toMatchObject({ kind: 'search', label: 'logement Strasbourg' });
  });
});

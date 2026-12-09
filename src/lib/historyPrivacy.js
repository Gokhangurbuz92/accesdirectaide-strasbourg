/**
 * R13 (AIPD extension C11, condition E2, 09/12/2026) — what a search may leave in the person's opt-in history (PURE, shared by the browser and the server).
 * The history keeps the search text only when it reveals nothing sensitive: a query that names a special-category subject (RGPD art. 9: health,
 * disability, sexual life, religion, origin / migration status; art. 10: offences and convictions; violence) or carries an identifier (long number,
 * e-mail, phone, NIR-like) is recorded as a plain « Recherche » with no text and no link to the query. Conservative by design: a false positive only
 * loses the re-run shortcut.
 */
/** @param {unknown} s @returns {string} */
const norm = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

/** short acronyms and words matched as WHOLE words only (accent-free, lower case) */
export const SENSITIVE_WORDS = Object.freeze([
  'vih', 'sida', 'aah', 'pch', 'rqth', 'mdph', 'ivg', 'ald', 'ame', 'ehpad', 'samsah', 'savs', 'esat', 'ime', 'itep', 'sessad', 'mas', 'fam', 'viol',
  'oqtf', 'cada', 'huda', 'ofpra', 'cnda', 'asile', 'spip', 'lgbt', 'gay', 'trans', 'juif', 'islam', '3919', '119', 'prison', 'casier', 'battue', 'battues',
]);
/** longer stems matched at a word start: health and disability, violence, migration status, religion, sexual life, unions (art. 9), offences (art. 10) */
export const SENSITIVE_STEMS = Object.freeze([
  'sante', 'malad', 'cancer', 'hepatit', 'diabet', 'handicap', 'invalid', 'psychi', 'psycho', 'depress', 'suicid', 'addict', 'drogue', 'alcool',
  'toxico', 'enceinte', 'grossesse', 'avortement', 'hopital', 'hospitalis', 'medic', 'therap', 'autis', 'alzheimer', 'dialyse', 'chimio',
  'violen', 'agress', 'harcel', 'inceste', 'maltrait', 'prostitu', 'emprise',
  'sans papier', 'sans-papier', 'titre de sejour', 'refugi', 'naturalis', 'regularis',
  'religi', 'musulm', 'juda', 'chretien', 'mosquee', 'synagogue', 'homosex', 'lesbi', 'transgen', 'syndica',
  'detenu', 'detention', 'incarcer', 'condamn', 'penal', 'garde a vue',
]);

/** 9+ digits (phone, NIR, IBAN, card) or an e-mail; a postal code (5 digits) stays */
const IDENTIFIER = /(\d[\s.-]?){9,}|@/;

/** true when the query may be kept as typed in the history
 * @param {unknown} query @returns {boolean} */
export function searchKeepable(query) {
  if (IDENTIFIER.test(String(query || ''))) return false;
  const q = ` ${norm(query).replace(/[^a-z0-9\s-]/g, ' ').replace(/\s+/g, ' ')} `;
  return !SENSITIVE_WORDS.some((w) => q.includes(` ${w} `)) && !SENSITIVE_STEMS.some((st) => q.includes(` ${st}`));
}

export const GENERIC_SEARCH_LABEL = 'Recherche';

/** the history entry for a search: the query only when keepable, otherwise a generic label without any text or link to it
 * @param {unknown} query @returns {{ kind: 'search', label: string, ref: string } | null} */
export function searchHistoryEntry(query) {
  const q = String(query || '').trim().slice(0, 120);
  if (!q) return null;
  if (!searchKeepable(q)) return { kind: 'search', label: GENERIC_SEARCH_LABEL, ref: '/recherche' };
  return { kind: 'search', label: q, ref: `/recherche?q=${encodeURIComponent(q)}` };
}

/**
 * R13 (AIPD extension C11, condition E2, 09/12/2026) — what a search may leave in the person's opt-in history (PURE, shared by the browser and the server).
 * The history keeps a search only when it reveals nothing sensitive: a query that names a special-category subject (RGPD art. 9: health,
 * disability, sexual life, religion, origin / migration status; art. 10: offences and convictions; violence) or carries an identifier (long number,
 * e-mail, phone, NIR-like) is NOT RECORDED AT ALL. R13 closure (owner retention proposal 10/12/2026, « sensitive or identifying searches never
 * retained »): before, such a search left a generic « Recherche » entry with its date — no text, but the entry itself (and its time) showed that a
 * sensitive search had been made, since an ordinary search keeps its words. Conservative by design: a false positive only loses the re-run shortcut.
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

/** the history entry for a search, or null when nothing may be kept (empty, sensitive or identifying query: no entry at all, not even a generic one)
 * @param {unknown} query @returns {{ kind: 'search', label: string, ref: string } | null} */
export function searchHistoryEntry(query) {
  const q = String(query || '').trim().slice(0, 120);
  if (!q || !searchKeepable(q)) return null;
  return { kind: 'search', label: q, ref: `/recherche?q=${encodeURIComponent(q)}` };
}

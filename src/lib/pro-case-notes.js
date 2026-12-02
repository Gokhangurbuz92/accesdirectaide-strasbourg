// @ts-check
import { memberLabel } from './memberLabel.js';

/**
 * A25: who wrote a case note — the member's label (display name, else « Membre xxxx »: owner rule 02/12/2026, never the login e-mail); a member who
 * left the team shows « compte inactif », never an internal id.
 * @param {string | null | undefined} authorId @param {{ id: string, label?: string, displayName?: string | null }[] | null | undefined} members the organisation's ACTIVE members
 * @param {import('i18next').TFunction} t @returns {string}
 */
export function noteAuthor(authorId, members, t) {
  const m = authorId ? (members || []).find((x) => x.id === authorId) : null;
  return m ? memberLabel(m, /** @type {any} */ (t)) : t('pro:cases.inactive_account', 'compte inactif');
}

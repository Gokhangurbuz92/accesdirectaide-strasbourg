// @ts-check
/**
 * Owner rules CR-01 C1 (01/12/2026) and 02/12/2026: how the interface names a member of a structure — their display name, else a label the server
 * already computed (`label`), else « Membre » and the last four characters of the account id. Never the login e-mail, even when the member object
 * carries one (the team screen of an administrator shows the address separately, explicitly labelled « Adresse de connexion »).
 * Server twin: api/_utils/member-label.js.
 */

/** @typedef {{ id?: unknown, displayName?: unknown, label?: unknown }} MemberLike */

/**
 * @param {MemberLike | null | undefined} member
 * @param {((key: string, fallback: string, values?: Record<string, unknown>) => string) | null} [t] the i18n function (French when absent)
 * @returns {string}
 */
export function memberLabel(member, t = null) {
  const name = typeof member?.displayName === 'string' ? member.displayName.trim() : '';
  if (name) return name.slice(0, 80);
  const given = typeof member?.label === 'string' ? member.label.trim() : '';
  if (given && !given.includes('@')) return given.slice(0, 80);
  const ref = String(member?.id ?? '').slice(-4);
  return t ? t('pro:member_label.neutral', 'Membre {{ref}}', { ref }) : `Membre ${ref}`;
}

/** the first character for an avatar badge (never from the e-mail) @param {MemberLike | null | undefined} member @param {Parameters<typeof memberLabel>[1]} [t] */
export const memberInitial = (member, t = null) => (memberLabel(member, t).trim()[0] || '?').toUpperCase();

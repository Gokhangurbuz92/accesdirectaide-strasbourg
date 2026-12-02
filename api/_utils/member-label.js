// @ts-check
/**
 * Owner rules CR-01 C1 (01/12/2026) and 02/12/2026: a member of a structure is labelled by their display name, else « Membre » and the last four
 * characters of their account id — never by their login e-mail (lists, selects, toasts, screen-reader text, attestations, public profiles).
 * The client twin is src/lib/memberLabel.js; tests/unit/r12-no-email-member-label.test.js guards the repository against e-mail fallbacks.
 */
import { sql } from 'drizzle-orm';

/** the neutral label in SQL (the "ProUser" row is aliased `u`) */
export const NEUTRAL_MEMBER_LABEL_SQL = sql`'Membre ' || right(u.id, 4)`;
/** the member label in SQL: the display name of the LEFT JOINed "ProProfile" aliased `p`, else the neutral label */
export const MEMBER_LABEL_SQL = sql`coalesce(nullif(btrim(p."displayName"), ''), ${NEUTRAL_MEMBER_LABEL_SQL})`;

/** the neutral label of an account id @param {unknown} id @returns {string} */
export const neutralMemberLabel = (id) => `Membre ${String(id ?? '').slice(-4)}`;

/**
 * A member's label: the display name (trimmed, at most 80 characters) or the neutral label. Any `email` on the member is ignored on purpose.
 * @param {{ id?: unknown, displayName?: unknown } | null | undefined} member @returns {string}
 */
export function memberDisplayLabel(member) {
  const name = typeof member?.displayName === 'string' ? member.displayName.trim() : '';
  return name ? name.slice(0, 80) : neutralMemberLabel(member?.id);
}

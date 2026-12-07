// @ts-check
/**
 * R11-E (CC:OPP-10/17, directive 03 §5: violence, coercive control, shared device) — the « Quitter rapidement » button and the crisis numbers.
 *   - The button REPLACES this page with a neutral site (the back button does not come back to it) and empties this tab's session storage. It does NOT
 *     erase the browser history, and the screen says so (never claim more): private browsing or deleting the history is the person's own step.
 *   - Crisis numbers: only the numbers of the catalogue (data/reference/social-domains.v1.json « emergency », official numbers verified 01/11/2026),
 *     cited with the Service-Public fiche that lists them (data/reference/life-situations.v1.json emergencySource). No other number is ever written.
 */
import { EMERGENCY_FICHE, EMERGENCY_NUMBERS, SITUATION_BY_ID } from './lifeSituations.js';

/** where the button goes: a neutral public site, opened in place of the current page */
export const QUICK_EXIT_URL = 'https://meteofrance.com/';
/** the numbers shown first on a safety-sensitive page (violence, children, vulnerable adults, suicide prevention, life-threatening emergency) */
export const SAFETY_NUMBERS = Object.freeze(['3919', '17', '112', '114', '119', '3133', '3114', '116006'].filter((n) => Object.prototype.hasOwnProperty.call(EMERGENCY_NUMBERS, n)));
export { EMERGENCY_FICHE, EMERGENCY_NUMBERS };

/** is a « Ma situation » page safety-sensitive (the quick-exit button is shown) @param {string | undefined | null} id */
export function sensitiveSituation(id) {
  const s = id ? SITUATION_BY_ID.get(id) : null;
  return Boolean(s && (s.danger || s.family === 'violences'));
}

/**
 * Leave now: empty this tab's session storage, then replace the page (no history entry left behind for THIS page). @param {{ location?: { replace: (u: string) => void }, sessionStorage?: { clear: () => void } }} [w]
 */
export function quickExit(w = /** @type {any} */ (typeof window !== 'undefined' ? window : {})) {
  try { w.sessionStorage?.clear(); } catch { /* storage blocked: nothing kept */ }
  try { w.location?.replace(QUICK_EXIT_URL); } catch { /* the link fallback of the component still works */ }
}

/** R12.2-D: the keyboard way out — the Shift key pressed this many times in a row (no other key between), each press within QUICK_EXIT_GAP_MS of the last */
export const QUICK_EXIT_PRESSES = 3;
export const QUICK_EXIT_GAP_MS = 1000;

/**
 * R12.2-D (citizen needs study, persona « victime de violences »): a counter for the « Shift three times » shortcut of « Quitter rapidement » (the
 * pattern of public-service exit buttons: a modifier key, so it never fires while typing a letter). A held key (auto-repeat) or any other key resets it.
 * Pure: the component feeds it keydown events and calls quickExit() when it returns true. @returns {(e: { key: string, repeat?: boolean, timeStamp: number }) => boolean}
 */
export function quickExitShortcut(presses = QUICK_EXIT_PRESSES, gap = QUICK_EXIT_GAP_MS) {
  let count = 0; let last = -Infinity;
  return (e) => {
    if (e.key !== 'Shift') { count = 0; return false; }
    if (e.repeat) return false;
    count = e.timeStamp - last <= gap ? count + 1 : 1;
    last = e.timeStamp;
    if (count >= presses) { count = 0; return true; }
    return false;
  };
}

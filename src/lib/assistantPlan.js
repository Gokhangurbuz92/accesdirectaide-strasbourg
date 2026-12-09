// @ts-check
/**
 * D17 (owner decision 09/12/2026, AIPD-EXT-D17-PLAN § 2) — « Utiliser mon plan (Mon Parcours) » in the Boussole Sociale.
 *
 * Off by default, per conversation (component state only: never in localStorage, never remembered by the server). Offered only when the server says
 * the option is open (GET /api/status → features.assistantPlanContext) AND the visitor is a signed-in person (GET /api/auth/me, session kind « user »).
 * When the box is ticked, every question re-reads the person's OWN Mon Parcours (GET /api/citizen/parcours, her session) and attaches only, for each
 * OPEN step of the reviewed list: { code, status } — at most 20. Never a note, title, date, structure, history, document or identifier.
 * The server re-validates the same allow-list (api/lib/assistant-plan-context.js).
 */
import { useEffect, useState } from 'react';
import { citizenApi } from '@/lib/citizenApi';
import { fetchServerFeature } from '@/lib/serverFeatures';
import { rdvMessagingClient } from '@/api/rdv-messaging-client';

export const PLAN_MAX_ITEMS = 20;
/** the open states (the server's PLAN_OPEN_STATUSES): a closed or decided step is never sent */
export const PLAN_OPEN_STATUSES = Object.freeze(['NOT_STARTED', 'IN_PROGRESS', 'DOCUMENTS_REQUIRED', 'READY', 'SUBMITTED', 'WAITING_ORGANIZATION', 'ADDITIONAL_INFORMATION']);
const CODE_RE = /^[A-Z][A-Z0-9_]{2,59}$/;

/**
 * the minimised plan of a GET /api/citizen/parcours answer
 * @param {unknown} data @returns {Array<{ code: string, status: string }>}
 */
export function planForAssistant(data) {
  const items = data && typeof data === 'object' && Array.isArray(/** @type {any} */ (data).items) ? /** @type {any[]} */ (/** @type {any} */ (data).items) : [];
  /** @type {Array<{ code: string, status: string }>} */
  const out = [];
  for (const i of items) {
    if (out.length >= PLAN_MAX_ITEMS) break;
    const code = i && typeof i.stepType === 'string' ? i.stepType : '';
    const status = i && typeof i.status === 'string' ? i.status : '';
    if (CODE_RE.test(code) && PLAN_OPEN_STATUSES.includes(status)) out.push({ code, status });
  }
  return out;
}

/** the person's minimised plan, read now; null when it cannot be read @param {{ listParcours: () => Promise<unknown> }} [api] */
export async function fetchPlanForAssistant(api = citizenApi) {
  try { return planForAssistant(await api.listParcours()); } catch { return null; }
}

/** is the option offered: server feature open AND a signed-in person (fail closed on any error) */
export async function planOptionAvailable() {
  if (!(await fetchServerFeature('assistantPlanContext'))) return false;
  try {
    const me = /** @type {any} */ (await rdvMessagingClient.authMe());
    return me?.session?.kind === 'user';
  } catch { return false; }
}

/** true once both checks passed; asked only while the assistant is open @param {boolean} enabled */
export function usePlanOptionAvailable(enabled) {
  const [on, setOn] = useState(false);
  useEffect(() => {
    if (!enabled) return undefined;
    let alive = true;
    planOptionAvailable().then((v) => { if (alive) setOn(v); });
    return () => { alive = false; };
  }, [enabled]);
  return enabled && on;
}

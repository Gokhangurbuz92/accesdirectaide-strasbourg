// @ts-nocheck
import { citizenHandler } from '../../_utils/citizen-handler.js';
import { getPreferences, setPreference } from '../../_services/citizen-account.js';
import { getPrivacyPrefs, setPrivacyPref } from '../../_services/citizen-privacy-prefs.js';

/**
 * GET /api/citizen/preferences   PUT /api/citizen/preferences { channel, category, enabled, consentGiven? }  (SMS, push and every marketing option need consentGiven:true and are recorded in the consent ledger)
 * R11-E: GET ?privacy=1 → { privacy: { neutralNotices, situationRecheck, situationRecheckOffered, nightNudges } }; PUT { privacy: 'neutral_notices' | 'situation_recheck' | 'night_nudges', enabled }
 * (api/_services/citizen-privacy-prefs.js — both off by default; « situation_recheck » can be switched on only while citizen.action_plan is open).
 */
export default citizenHandler('preferences', ['GET', 'PUT'], async (citizen, req) => {
  if (req.method === 'GET') {
    if (req.query?.privacy === '1') return { ok: true, status: 200, privacy: await getPrivacyPrefs(citizen.id) };
    return { ok: true, status: 200, preferences: await getPreferences(citizen.id) };
  }
  if (req.body && typeof req.body === 'object' && 'privacy' in req.body) return setPrivacyPref(citizen.id, req.body);
  return setPreference(citizen.id, req.body);
});

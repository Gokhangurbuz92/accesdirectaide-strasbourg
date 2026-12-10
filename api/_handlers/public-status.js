// @ts-nocheck
/**
 * PKG-10 / P24 — public status: what a person can rely on right now, in plain French, WITHOUT internals (no host, version, count, threshold, error text).
 *   GET /api/status → { checkedAt, features: { sharedDossiers, diagnosticShare, hdsGateway, assistantPlanContext, savedResults, audienceMeasurement }, monitoring: fresh | stale | unknown, components: [{ id, label, state, text }] }   state ∈ operational | degraded | unavailable | info
 *   features (G14-R4): two booleans the browser uses to offer sharing only when the server serves it (api/_utils/capabilities.js sharingAvailability)
 * Components are real dependencies, each checked here with a short time limit:
 *   - comptes : the database answers (SELECT 1)                      → accounts, appointments, dossier sharing
 *   - emails  : the mail configuration (no message is sent)          → only resend / mailjet / msgraph (R42) with credentials count as real delivery; « test » is said to be a test
 *   - assistant : the LOCAL model server answers on loopback (/api/tags, 1.5 s); an external endpoint is never contacted and counts as unavailable (AI policy)
 *   - donnees : the WS2 launch manifest — while launchReady is false the aid records are « en cours de vérification » (never « vérifiées »)
 * Cached 30 s in memory so the page cannot be used to load the database.
 */
import fs from 'node:fs';
import path from 'node:path';
import { sql } from 'drizzle-orm';
import { db } from '../../src/db/index.js';
import { getMailerStatus } from '../_utils/mailer.js';
import { AIProviderPolicy, LOCALITY } from '../lib/ai-policy.js';
import { isPublicBetaRestricted, openSurfaces } from '../_utils/public-beta.js';
import { audienceMeasurementAvailable, capabilityOpen, savedResultsAvailable, sharingAvailability } from '../_utils/capabilities.js';
import { hdsGatewayState } from '../_utils/hds-gateway.js';
import { planContextOpen } from '../lib/assistant-plan-context.js';

/** features + hdsGateway (G14-R4, QA v81 DTA-B33): whether this server can issue HDS tickets — a boolean, no origin or reason. The browser skips the
 * ticket request (and its expected 503 HDS_GATEWAY_NOT_CONFIGURED) only when this is explicitly false. */
// D17: assistantPlanContext — whether the assistant accepts the opt-in « utiliser mon plan » (ai.citizen_plan_context + citizen.parcours + assistant open);
// closed, the browser hides the toggle
// R13 A12: savedResults — « Enregistrer ces pistes dans mon espace » is served (citizen.saved_diagnostic + citizen.favorites open)
const statusFeatures = () => ({ ...sharingAvailability(), hdsGateway: hdsGatewayState().ready, assistantPlanContext: planContextOpen(), savedResults: savedResultsAvailable(),
  audienceMeasurement: audienceMeasurementAvailable() });

const TTL_MS = 30000;
let cache = null;
const withTimeout = (p, ms) => Promise.race([p, new Promise((_, rej) => setTimeout(() => rej(new Error('TIMEOUT')), ms).unref?.())]);

/** newest health-alert run seen by the last database check (undefined: not read) */
let monitoringAt;
async function database(sharing = true) {
  // G14-R4: dossier sharing is named only when citizen.shared_dossier is really open (the server answered 503 while the page said it worked)
  const what = sharing ? 'Les comptes, les rendez-vous et le partage de dossier' : 'Les comptes et les rendez-vous';
  const rest = sharing ? '' : ' Le partage de dossier n\'est pas encore ouvert.';
  // R11-F (D4 § 9): the same single query also reads the time of the newest hourly health check, so the external watchdog can tell a platform whose
  // own monitoring stopped (« monitoring: stale ») — one word, no time, no count, no host
  try { const r = await withTimeout(db.execute(sql`SELECT 1 AS ok, (SELECT MAX("startedAt") FROM "CronRun" WHERE job = 'health-alert') AS hb`), 2000);
    monitoringAt = r?.rows?.[0]?.hb ?? null; return { state: 'operational', text: `${what} fonctionnent.${rest}` }; }
  catch { monitoringAt = undefined; return { state: 'unavailable', text: `${what} sont indisponibles pour le moment.${rest}` }; }
}

/** the in-platform hourly check runs at :07; older than 135 min = two missed runs → « stale »; nothing recorded or unreadable → « unknown » */
export const MONITORING_STALE_MINUTES = 135;
/** @param {unknown} at @param {number} [nowMs] @returns {'fresh' | 'stale' | 'unknown'} */
export function monitoringFreshness(at, nowMs = Date.now()) {
  const t = at instanceof Date ? at.getTime() : Date.parse(String(at ?? ''));
  if (!at || !Number.isFinite(t)) return 'unknown';
  return nowMs - t > MONITORING_STALE_MINUTES * 60_000 ? 'stale' : 'fresh';
}
function emails() {
  const m = getMailerStatus();
  if (m.deliverable && ['resend', 'mailjet', 'msgraph'].includes(m.provider)) return { state: 'operational', text: 'Les e-mails (confirmation, rappels) sont envoyés.' };
  if (m.provider === 'test') return { state: 'degraded', text: 'Environnement de test : aucun e-mail réel n\'est envoyé.' };
  return { state: 'unavailable', text: 'L\'envoi des e-mails n\'est pas configuré : les confirmations par e-mail ne partent pas.' };
}
async function assistant() {
  const endpoint = process.env.OLLAMA_BASE_URL || 'http://127.0.0.1:11434';
  if (AIProviderPolicy.classifyLocality(endpoint) !== LOCALITY.LOCAL_LOOPBACK) return { state: 'unavailable', text: 'L\'assistant est indisponible.' };
  try {
    const r = await withTimeout(fetch(new URL('/api/tags', endpoint)), 1500);
    return r.ok ? { state: 'operational', text: 'L\'assistant répond (modèle exécuté par AccesDirectAide, aucun service externe).' } : { state: 'unavailable', text: 'L\'assistant est indisponible.' };
  } catch { return { state: 'unavailable', text: 'L\'assistant est indisponible : le reste du site fonctionne sans lui.' }; }
}
function donnees() {
  let ready = false;
  try { ready = JSON.parse(fs.readFileSync(path.join(process.cwd(), 'data/strasbourg/ws2-source-manifest.json'), 'utf8')).launchReady === true; } catch { ready = false; }
  // launch-readiness item 46 (D-5 v2): the records are checked automatically against their official sources — never presented as a person's review
  return ready ? { state: 'operational', text: 'Les fiches publiées sont vérifiées automatiquement à partir de leurs sources officielles.' }
    : { state: 'info', text: 'Les fiches d\'aides et de structures sont en cours de vérification automatique à partir de leurs sources officielles : vérifiez toujours auprès de l\'organisme.' };
}

/**
 * R29: during the public beta the accounts, appointments, e-mails and the assistant are CLOSED, not « working » — the page said « Les comptes, les
 * rendez-vous et le partage de dossier fonctionnent » while every one of those screens was closed. The database check then says whether the published
 * information can be read; the published records were each checked automatically on their source (the date is on every record).
 */
async function betaStatus() {
  const c = await database();
  // 19/11/2026: after the 6B opening (ADA_BETA_OPEN_SURFACES contains « accounts », narrow scope) the page still said that accounts were closed and that no
  // e-mail was sent — both false. With accounts open: personal accounts follow the database check, appointments and dossier sharing stay announced as closed
  // (their surfaces are separate), and the e-mails follow the real mail configuration but only for what is sent (account e-mails, no reminders).
  const surfaces = openSurfaces();
  const accounts = surfaces.has('accounts');
  // R3H (live audit 24/11/2026): with appointments and the citizen assistant opened (surface AND capability), the page still said both were closed
  const booking = accounts && surfaces.has('appointments') && capabilityOpen('citizen.booking');
  // G14-R4: the documents surface alone is not sharing — the capability citizen.shared_dossier must be open too (otherwise every request answers 503)
  const sharing = surfaces.has('documents') && sharingAvailability().sharedDossiers;
  const closedRest = !booking && !sharing ? ' Les rendez-vous et le partage de dossier ne sont pas encore ouverts.'
    : !booking ? ' Les rendez-vous ne sont pas encore ouverts.' : !sharing ? ' Le partage de dossier n\'est pas encore ouvert.' : '';
  const bookingText = booking ? ' Les demandes de rendez-vous en ligne sont ouvertes auprès des lieux qui les proposent.' : '';
  const comptes = !accounts ? { state: 'info', text: 'Pendant la bêta publique, les comptes, les rendez-vous et le partage de dossier ne sont pas encore ouverts.' }
    : c.state === 'operational' ? { state: 'operational', text: `Les comptes personnels fonctionnent (création, connexion, Mon Espace, suppression du compte).${bookingText}${closedRest}` }
      : { state: 'unavailable', text: `Les comptes personnels${booking ? ' et les rendez-vous' : ''} sont indisponibles pour le moment.${closedRest}` };
  const assistantOpen = surfaces.has('assistant') && capabilityOpen('ai.citizen_assistant');
  const m = accounts ? emails() : null;
  const mail = !accounts ? { state: 'info', text: 'Pendant la bêta publique, aucun e-mail n\'est envoyé.' }
    : m.state === 'operational' ? { state: 'operational', text: 'Les e-mails du compte (confirmation de l\'adresse, mot de passe oublié, suppression) sont envoyés.' } : m;
  return {
    checkedAt: new Date().toISOString(),
    features: statusFeatures(),
    monitoring: monitoringFreshness(monitoringAt),
    components: [
      { id: 'site', label: 'Site', ...(c.state === 'operational' ? { state: 'operational', text: 'Le site répond et les fiches publiées peuvent être consultées.' } : { state: 'unavailable', text: 'Les fiches ne peuvent pas être consultées pour le moment.' }) },
      { id: 'comptes', label: 'Comptes et rendez-vous', ...comptes },
      { id: 'emails', label: 'E-mails', ...mail },
      { id: 'assistant', label: 'Assistant', state: 'info', text: assistantOpen
        ? 'L\'assistant citoyen est ouvert : il oriente vers des fiches publiées et des lieux d\'accueil, sans enregistrer la conversation. Il peut se tromper ; seul l\'organisme concerné décide de vos droits.'
        : 'Pendant la bêta publique, l\'assistant n\'est pas ouvert.' },
      { id: 'donnees', label: 'Informations sur les aides', state: 'info', text: 'Chaque fiche publiée a été vérifiée automatiquement sur sa source officielle, à la date indiquée sur la fiche. Seul l\'organisme concerné décide de vos droits.' },
    ],
  };
}

export async function computeStatus() {
  if (isPublicBetaRestricted()) return betaStatus();
  const features = statusFeatures();
  const [c, a] = await Promise.all([database(features.sharedDossiers), assistant()]);
  return {
    checkedAt: new Date().toISOString(),
    features,
    monitoring: monitoringFreshness(monitoringAt),
    components: [
      { id: 'site', label: 'Site', state: 'operational', text: 'Le site répond.' },
      { id: 'comptes', label: 'Comptes et rendez-vous', ...c },
      { id: 'emails', label: 'E-mails', ...emails() },
      { id: 'assistant', label: 'Assistant', ...a },
      { id: 'donnees', label: 'Informations sur les aides', ...donnees() },
    ],
  };
}

export default async function handler(req, res) {
  res.setHeader?.('Cache-Control', 'no-store');
  if (req.method !== 'GET') return res.status(405).json({ error: 'Méthode non autorisée' });
  if (!cache || Date.now() - cache.at > TTL_MS) cache = { at: Date.now(), body: await computeStatus() };
  return res.status(200).json(cache.body);
}

/** tests only */
export const _resetStatusCache = () => { cache = null; };

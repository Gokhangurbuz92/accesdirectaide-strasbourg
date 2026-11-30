// @ts-check
/**
 * B6 (owner decision 30/11/2026) — how many e-mails the real provider accepted or refused today (Paris day) and this month, counted in KV without any
 * address, subject or category of person: one counter per outcome. Read by the hourly health check, which warns at 150 accepted e-mails a day (owner's
 * threshold; the Mailjet Free plan allows 200 a day and 6,000 a month — mailjet.com/pricing, read 30/11/2026) and on any refused send (quota, provider
 * refusal, network), so an important e-mail is never lost silently. No paid upgrade is ever triggered here.
 */
import { kv as defaultKv } from '../_utils/kv.js';

export const MAIL_DAILY_WARN = 150;          // owner, 30/11/2026
export const MAIL_DAILY_LIMIT = 200;         // Mailjet Free plan (mailjet.com/pricing, read 30/11/2026)
export const MAIL_MONTHLY_LIMIT = 6000;      // idem
export const MAIL_MONTHLY_WARN = 4800;       // 80 % of the monthly allowance
const PREFIX = 'ada:mail-volume:v1';
const REAL = new Set(['mailjet', 'resend', 'msgraph']);
const DAY_TTL = 40 * 86400; const MONTH_TTL = 70 * 86400;

/** the Paris calendar day and month of an instant @param {Date} [now] */
export function parisPeriod(now = new Date()) {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Paris', year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(now).map((x) => [x.type, x.value]));
  return { day: `${p.year}-${p.month}-${p.day}`, month: `${p.year}-${p.month}` };
}

/** the counter an outcome goes to, or null (test outbox, no provider, sandbox, invalid message: nothing left for a real mailbox) @param {any} out */
export function volumeBucket(out) {
  if (!out || !REAL.has(String(out.provider || ''))) return null;
  if (out.outcome === 'PROVIDER_ACCEPTED') return 'accepted';
  if (out.outcome !== 'NOT_DELIVERED') return null;
  const code = String(out.errorCode || '').toLowerCase();
  if (code === 'suppressed') return 'suppressed';
  if (out.providerStatus === 429 || /quota|limit/.test(code)) return 'failed_quota';
  return out.failure === 'retryable' ? 'failed_retryable' : out.failure === 'not_configured' ? 'failed_not_configured' : 'failed_permanent';
}

/** best effort: never throws, never delays a send beyond one KV round trip @param {any} out @param {{ kv?: any, now?: Date }} [deps] */
export async function recordMailOutcome(out, { kv = defaultKv, now = new Date() } = {}) {
  const bucket = volumeBucket(out); if (!bucket) return false;
  const { day, month } = parisPeriod(now);
  try {
    const dk = `${PREFIX}:d:${day}:${bucket}`; await kv.incr(dk); await kv.expire(dk, DAY_TTL);
    if (bucket === 'accepted') { const mk = `${PREFIX}:m:${month}:accepted`; await kv.incr(mk); await kv.expire(mk, MONTH_TTL); }
    return true;
  } catch { return false; }
}

export const BUCKETS = Object.freeze(['accepted', 'failed_quota', 'failed_retryable', 'failed_permanent', 'failed_not_configured', 'suppressed']);
/** today's and this month's counts @param {{ kv?: any, now?: Date }} [deps] */
export async function readMailVolume({ kv = defaultKv, now = new Date() } = {}) {
  const { day, month } = parisPeriod(now);
  /** @type {Record<'accepted' | 'failed_quota' | 'failed_retryable' | 'failed_permanent' | 'failed_not_configured' | 'suppressed', number>} */
  const today = { accepted: 0, failed_quota: 0, failed_retryable: 0, failed_permanent: 0, failed_not_configured: 0, suppressed: 0 };
  for (const b of /** @type {(keyof typeof today)[]} */ (BUCKETS)) today[b] = Number(await kv.get(`${PREFIX}:d:${day}:${b}`)) || 0;
  return { day, month, today, monthAccepted: Number(await kv.get(`${PREFIX}:m:${month}:accepted`)) || 0 };
}

/** which alerts the counts raise (names, French messages for the owner, counts only) @param {Awaited<ReturnType<typeof readMailVolume>>} v */
export function evaluateMailVolume(v) {
  const t = v.today; const failed = t.failed_quota + t.failed_retryable + t.failed_permanent + t.failed_not_configured;
  const alerts = [];
  if (t.accepted >= MAIL_DAILY_WARN) alerts.push({ name: 'mail.daily_volume', message: `E-mails : ${t.accepted} envoyés aujourd’hui (${v.day}), seuil d’alerte ${MAIL_DAILY_WARN} ; le forfait gratuit Mailjet en accepte ${MAIL_DAILY_LIMIT} par jour. Au-delà, les e-mails sont refusés jusqu’à demain : vérifiez l’usage avant toute décision de forfait.` });
  if (v.monthAccepted >= MAIL_MONTHLY_WARN) alerts.push({ name: 'mail.monthly_volume', message: `E-mails : ${v.monthAccepted} envoyés ce mois-ci (${v.month}) sur ${MAIL_MONTHLY_LIMIT} autorisés par le forfait gratuit Mailjet.` });
  if (failed > 0) alerts.push({ name: 'mail.send_failed', message: `E-mails non envoyés aujourd’hui (${v.day}) : ${failed} (quota ${t.failed_quota}, temporaire ${t.failed_retryable}, refus ${t.failed_permanent}, configuration ${t.failed_not_configured}). Consultez les journaux « mailer.provider_error » / « mailer.undelivered ».` });
  return { ok: alerts.length === 0, failed, alerts };
}

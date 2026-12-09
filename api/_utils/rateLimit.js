// @ts-nocheck
import logger from './logger.js';
// Rate Limiter: Upstash REST (Primary) + In-Memory Fallback
import crypto from 'crypto';
import { Redis } from '@upstash/redis';
import { Ratelimit } from '@upstash/ratelimit';
import { env } from './env.js';
import { clientIp } from './client-ip.js';
import { kvClientOptions } from './kv-options.js';

// 1. Determine Backend Type
// STRICT: Only use REST API (Upstash / Vercel KV)
const envUrl = env.kv.url;
const envToken = env.kv.token;

// Robust check: must have URL starting with https:// and a token
const hasHttpKv = !!(envUrl && envUrl.startsWith('https://') && envToken);
const BACKEND_NAME = hasHttpKv ? "KV_REST_API" : "MEMORY";
const IS_PRODUCTION = env.runtime.vercelEnv === 'production';

logger.info(`[RateLimit] Init: Backend=${BACKEND_NAME} Env=${env.runtime.vercelEnv}`);

// 2. Initialize Clients
let redisClient = null; // Module-level singleton
const limiterCache = new Map(); // Cache for per-action limiters

if (hasHttpKv) {
    redisClient = new Redis(kvClientOptions({ url: envUrl, token: envToken }));
}

// Fallback in-memory store
const memoryStore = new Map();

const CONFIG = {
    OTP_GEN: { limit: 3, window: 60 },      // 3 per min
    OTP_VERIFY: { limit: 5, window: 60 },   // 5 per min
    BOOK: { limit: 10, window: 3600 },      // 10 per hour
    CONFIRM: { limit: 10, window: 3600 },   // 10 per hour
    FEEDBACK: { limit: 6, window: 600 },    // 6 per 10 min
    CONTACT_FORM: { limit: 5, window: 3600 }, // PKG-11 / P20: public contact form, 5 per hour per IP
    CONTENT_NOTICE: { limit: 5, window: 3600 }, // G14 / DSA art. 16: account-free notices and notifier appeals, 5 per hour per IP
    SOCIAL_REFERRAL_ASSISTED: { limit: 5, window: 900 },   // G14-PS: the person's re-authentication on a professional's screen, 5 per 15 min per member+ip
    SOCIAL_REFERRAL_CLAIM: { limit: 10, window: 900 },     // G14-PS: one-time referral codes entered by a person, 10 per 15 min
    REFERRAL_RECEIPT_VERIFY: { limit: 20, window: 900 },   // R12.1 D1-§11B-18: public check of a referral receipt, 20 per 15 min per IP
    CSP_REPORT: { limit: 20, window: 60 },
    PUBLIC_INDICATORS: { limit: 30, window: 60 },   // G8: public indicators (cached 6 h on the server; a page asks once)
    PUBLIC_OBSERVATOIRE: { limit: 30, window: 60 },   // G14-OBS: public observatoire JSON / CSV (cached 1 h on the server)
    PUBLIC_INTEROP: { limit: 30, window: 60 },   // R12.1: versioned interop exports of the public directory (closed unless ADA_INTEROP_EXPORT=open)
    SUPPORT_AVAILABILITY: { limit: 30, window: 60 },   // R12 T4: GET /api/support (anonymous operator availability, no personal data), per IP
    PUBLIC_SIGNAL: { limit: 10, window: 60 },   // G14-OBS: opt-in situation counter (one count per choice; fails closed: a count is dropped, nothing else)
    PUBLIC_AUDIENCE_HIT: { limit: 60, window: 60 },   // A18: first-party page count (one per route change; fails closed: a count is dropped, nothing else)
    TRANSLATION_READ: { limit: 120, window: 60 },   // R32: public translations of verified content (a page asks once or twice)
    EMAIL_CHANGE: { limit: 3, window: 3600 },  // launch-readiness item 66: address change requests, 3 per hour per account    // launch-readiness item 49: browser CSP violation reports, 20 per minute per IP (logged, never stored)
    DSR_EXPORT: { limit: 10, window: 3600 },  // PKG-11 audit: each export files a DSR request
    // Auth
    LOGIN_PRO: { limit: 5, window: 900 },   // 5 per 15 min
    REGISTER_PRO: { limit: 5, window: 3600 },  // 5 per hour
    MFA_VERIFY_PRO: { limit: 5, window: 900 }, // 5 per 15 min
    // R40: the second factor of ONE professional account (sign-in codes and enrolment codes share it; the IP limit above alone let addresses be rotated),
    // and the codes tried with ONE pending sign-in token
    MFA_VERIFY_PRO_USER: { limit: 5, window: 900 },
    MFA_VERIFY_PRO_TOKEN: { limit: 3, window: 300 },
    // R42-A08: enrolment secrets generated per account; enrolment invitations redeemed per account and per IP
    MFA_ENROL_START_PRO: { limit: 10, window: 900 },
    PRO_MFA_ENROL_REDEEM: { limit: 5, window: 3600 },
    REGISTER_INVITE: { limit: 5, window: 3600 }, // 5 per hour
    REFRESH_PRO: { limit: 10, window: 900 },  // 10 per 15 min
    PROCONNECT_PRO: { limit: 20, window: 900 },  // R46 / N09: ProConnect start / callback / complete per IP (the ADA second factor keeps its own limits)
    LOGIN_USER: { limit: 8, window: 900 },  // 8 per 15 min
    ADMIN_MFA_RECOVERY: { limit: 5, window: 900 },  // R11 / B11 part B: administrator recovery codes tried per address (the account lock counts them too)
    SIGNUP_USER: { limit: 5, window: 3600 }, // 5 per hour
    RESEND_VERIFY: { limit: 5, window: 3600 }, // 5 per hour
    FORGOT_USER: { limit: 5, window: 3600 }, // 5 per hour
    RESET_USER: { limit: 5, window: 3600 }, // 5 per hour
    RECOVERY_OBJECT: { limit: 10, window: 3600 }, // B11-A: « Ce n'est pas moi » links, 10 per hour per IP
    RESET_PASSWORD: { limit: 3, window: 3600 }, // 3 per hour
    RDV_PUBLIC_READ: { limit: 60, window: 60 }, // 60/min per authenticated user+ip
    RDV_PUBLIC_WRITE: { limit: 10, window: 60 }, // 10/min per authenticated user+ip
    // R38: account-free booking (no account to key on): per IP, per e-mail blind index, per manage token
    RDV_GUEST_READ: { limit: 30, window: 60 },
    RDV_GUEST_WRITE: { limit: 5, window: 60 },
    RDV_GUEST_EMAIL: { limit: 5, window: 86400 },
    RDV_GUEST_CONFIRM: { limit: 10, window: 600 },
    RDV_GUEST_MANAGE: { limit: 20, window: 600 },
    MESSAGE_USER_READ: { limit: 60, window: 60 }, // 60/min per user+ip
    MESSAGE_USER_SEND: { limit: 10, window: 300 }, // 10/5min per user+conversation+ip
    MESSAGE_USER_WRITE: { limit: 20, window: 300 }, // helper actions (create/get conversation)
    MESSAGE_PRO_READ: { limit: 120, window: 60 }, // 120/min per pro+ip
    MESSAGE_PRO_SEND: { limit: 20, window: 300 }, // 20/5min per pro+conversation+ip
    PARTNER_CALLBACK: { limit: 120, window: 60 }, // R3 / FA-D7: signed partner callbacks, 120/min per partner (a partner tool's burst; forged floods)
    DOSSIER_REDEEM: { limit: 20, window: 300 },   // RC5: share-token redemption per pro+ip
    SHARE_CREATE: { limit: 60, window: 600 },     // PKG-11 / PUB-6: public dossier creation per address (native QA peak: 42 in 10 min)
    DOSSIER_REVOKE: { limit: 10, window: 300 },   // RC5: owner revocation per dossier+ip
    DOSSIER_GRANTS: { limit: 30, window: 300 },   // RC5: owner grant management per dossier+ip
    // Search & Taxonomy
    SEARCH_AIDES: { limit: 30, window: 60 },      // 30 per min
    SEARCH_STRUCTURES: { limit: 30, window: 60 }, // 30 per min
    SEARCH_RESSOURCES: { limit: 60, window: 60 }, // 60 per min
    DREES_API: { limit: 30, window: 60 },         // 30 per min
    TAXONOMY: { limit: 60, window: 60 },          // 60 per min
    TERRITORY_LOOKUP: { limit: 60, window: 60 },  // R46 / P07: postal code → communes / QPV from the committed official references
    // Assistant (AI)
    ASSISTANT_CHAT: { limit: 10, window: 60 },    // 10 per min
    ASSISTANT_RECOS: { limit: 15, window: 60 },   // 15 per min
    // Diagnostic (OpenFisca)
    DIAGNOSTIC: { limit: 30, window: 60 },        // 30 per min (was 10; raised to avoid E2E 429)
    // Admin
    ADMIN_API: { limit: 60, window: 60 },          // 60 per min per IP
    // PKG-1 citizen account (per user + ip)
    CITIZEN_ACCOUNT_READ: { limit: 60, window: 60 },
    CITIZEN_ACCOUNT_WRITE: { limit: 30, window: 60 },
    // G14-CHAN: Web Push — subscribing / unsubscribing a device (per account + IP) and the messages one account may receive (per account, a day)
    CITIZEN_PUSH_SUBSCRIBE: { limit: 10, window: 3600 },
    PUSH_SEND_USER: { limit: 12, window: 86400 },
    // TG: the optional Telegram channel — creating a link code (per account + IP), the reminders one account may receive (per account, a day), and the
    // bot's webhook (per sending address: Telegram's servers; generous, the secret header is checked first)
    CITIZEN_TELEGRAM_LINK: { limit: 10, window: 3600 },
    TELEGRAM_SEND_USER: { limit: 12, window: 86400 },
    TELEGRAM_WEBHOOK: { limit: 300, window: 60 },
    // G14-AID: starting an assisted session (password + optional ADA Pro helper code), resuming alone with the password, « agir pour moi »: 6 per 15 min per account
    ASSIST_REAUTH: { limit: 6, window: 900 },
    // R12: endpoints that called a provider, a model or the mailer without any limit
    ASSISTANT_FEEDBACK: { limit: 20, window: 600 },
    PDF_EXPORT: { limit: 30, window: 60 },        // public record PDF, per IP (CPU)
    FALC_SUMMARIZE: { limit: 10, window: 60 },    // model call, per IP
    PRO_INVITE: { limit: 30, window: 3600 },      // invitation e-mails, per member
    // A23: tighter per-member budgets of the professional routes (api/_utils/pro-rate-limit.js), on top of the tenant read / write quota
    PRO_EXPORT: { limit: 20, window: 600 },       // dossier / organisation / report exports, SIAO sheets: 20 per 10 min
    PRO_AI: { limit: 10, window: 60 },            // model calls (assist, dossier synthesis, discovery agents): 10 per min
    PRO_UPLOAD: { limit: 20, window: 300 },       // dossier uploads (bodies up to 10 MB): 20 per 5 min
    OBSERVATORY_READ: { limit: 30, window: 3600 }, // FA-D9: institutional observatoire + export reads, per account (a frozen quarter does not change between reads)
};

function hashKey(/** @type {string} */ key) {
    return crypto.createHash('sha256').update(key).digest('hex').substring(0, 8);
}


// Action Classifications for Graceful Degradation
const PUBLIC_READ_ACTIONS = new Set([
    'SEARCH_AIDES', 'SEARCH_STRUCTURES', 'SEARCH_RESSOURCES', 
    'DREES_API', 'TAXONOMY', 'RDV_PUBLIC_READ', 'MESSAGE_USER_READ', 
    'MESSAGE_PRO_READ', 'ASSISTANT_CHAT', 'ASSISTANT_RECOS', 'DIAGNOSTIC', 'PDF_EXPORT', 'TERRITORY_LOOKUP', 'PUBLIC_INDICATORS', 'PUBLIC_INTEROP', 'PUBLIC_OBSERVATOIRE', 'SUPPORT_AVAILABILITY'
]);

// R43: the former AUTH_OR_SENSITIVE_MUTATION list was never read: shouldFailClosed() fails closed for EVERY action outside PUBLIC_READ_ACTIONS (unknown ones included)

/**
 * @param {string} action
 */
function shouldFailClosed(action) {
    if (!IS_PRODUCTION) return false;
    // Explicitly allow public reads to fail open
    if (PUBLIC_READ_ACTIONS.has(action)) return false;
    // Auth, sensitive mutations, and UNKNOWN actions fail closed
    return true;
}

// Internal: In-Memory Implementation
function checkRateLimitInMemory(action, /** @type {string | number | boolean | null | undefined} */ identifier) {
    // @ts-ignore
    const config = CONFIG[action] || DEFAULT_RATE_LIMIT;   // an unknown action uses the default instead of throwing
    const now = Date.now();
    const key = `${action}:${identifier}`;
    const hashedKey = hashKey(key);
    // Convert seconds to ms for memory check
    const windowMs = config.window * 1000;

    const record = memoryStore.get(key) || { count: 0, startTime: now };

    if (now - record.startTime > windowMs) {
        record.count = 0;
        record.startTime = now;
    }

    record.count++;
    memoryStore.set(key, record);

    if (record.count > config.limit) {
        logger.warn(`[AUDIT] Rate Limit Denied: Backend=${BACKEND_NAME} Action=${action} KeyHash=${hashedKey} Count=${record.count}`);
        return { allowed: false, error: getErrorObject() };
    }
    return { allowed: true };
}

// Internal: Vercel KV / Upstash REST Implementation
// @ts-ignore
async function checkRateLimitKV(action, /** @type {string | number | boolean | null | undefined} */ identifier) {
    // @ts-ignore
    const config = CONFIG[action] || DEFAULT_RATE_LIMIT;
    const key = `${action}:${identifier}`;
    const hashedKey = hashKey(key);

    try {
        // Reuse or Create Limiter for this Action
        let actionLimiter = limiterCache.get(action);

        if (!actionLimiter) {
            actionLimiter = new Ratelimit({
                redis: redisClient, // Reuse singleton client
                limiter: Ratelimit.slidingWindow(config.limit, `${config.window} s`),
                analytics: false,
                prefix: "@upstash/ratelimit"
            });
            limiterCache.set(action, actionLimiter);
        }

        const { success, remaining } = await actionLimiter.limit(key);

        if (!success) {
            logger.warn(`[AUDIT] Rate Limit Denied: Backend=${BACKEND_NAME} Action=${action} KeyHash=${hashedKey} Remaining=${remaining}`);
            return { allowed: false, error: getErrorObject() };
        }

        return { allowed: true };

    } catch (e) {
        logger.error(`[RateLimit] KV REST Error:`, e);

        // P0.4: FAIL-CLOSED in PRODUCTION for critical Auth actions only
        if (shouldFailClosed(action)) {
            logger.error(`[RateLimit] CRITICAL: Fail-Closed triggered for ${action} in Production. Blocking request.`);
            return {
                allowed: false,
                error: {
                    error: "Service indisponible",
                    message: "Une vérification de sécurité a échoué. Veuillez réessayer.",
                    code: "RATE_LIMIT_ERROR"
                },
                status: 503
            };
        }

        // Allow fallback in Dev/Preview
        logger.warn(`[RateLimit] Falling back to Memory Store (Non-Production)`);
        return checkRateLimitInMemory(action, identifier);
    }
}

/**
* @param {{ [x: string]: any; method?: string; url?: string; headers: any; query?: Record<string, any>; body?: any; cookies?: Record<string, any>; socket?: any; }} req
*/
export function getClientIp(req) {
    return clientIp(req, '127.0.0.1');   // launch-readiness item 48: the platform header on Vercel, address-shaped values only
}

function getErrorObject() {
    return {
        error: "Trop de tentatives.",
        message: "Veuillez patienter quelques minutes avant de réessayer.", // FALC
        code: "RATE_LIMITED"
    };
}

// Default fallback config for unknown actions — never crash
const DEFAULT_RATE_LIMIT = { limit: 30, window: 60 };

/**
 * V2 (privacy notice, D3): an identifier that carries an e-mail address (« email:x@y », « institution-forgot-to:x@y ») never reaches the counter store
 * in clear — the address part is replaced by a keyed hash (HMAC-SHA-256, server secret), so Upstash holds pseudonymous counters only. Other identifiers
 * (IP, ids) are unchanged.
 * @param {string | number | boolean | null | undefined} identifier
 */
export function pseudonymiseRateIdentifier(identifier) {
    const s = String(identifier ?? '');
    if (!s.includes('@')) return identifier;
    const i = s.indexOf(':');
    const prefix = i >= 0 && i < s.indexOf('@') ? s.slice(0, i + 1) : '';
    const secret = process.env.AUTH_SECRET || process.env.JWT_SECRET || 'ada-rate-limit';
    return `${prefix}h:${crypto.createHmac('sha256', secret).update(s.slice(prefix.length).toLowerCase()).digest('hex').slice(0, 32)}`;
}

// @ts-ignore
export async function checkRateLimit(action, /** @type {string | number | boolean | null | undefined} */ identifier) {
    identifier = pseudonymiseRateIdentifier(identifier);
    // @ts-ignore
    let config = CONFIG[action];
    if (!config) {
        logger.warn(`[RateLimit] Unknown action "${action}" — using default (${DEFAULT_RATE_LIMIT.limit}/${DEFAULT_RATE_LIMIT.window}s)`);
        config = DEFAULT_RATE_LIMIT;
    }

    if (hasHttpKv) {
        return checkRateLimitKV(action, identifier);
    } else {
        // P0.4: If KV is missing entirely in PRODUCTION
        if (shouldFailClosed(action)) {
            logger.error(`[RateLimit] CRITICAL: KV Credentials missing in Production for action ${action}. Fail-Closed.`);
            return {
                allowed: false,
                error: {
                    error: "Service indisponible",
                    message: "Configuration serveur incomplète.",
                    code: "RATE_LIMIT_CONFIG_ERROR"
                },
                status: 503
            };
        }

        // Fallback for Dev/Preview without credentials
        return checkRateLimitInMemory(action, identifier);
    }
}

/**
 * @param {{ status?: number } | null | undefined} result
 * @returns {number}
 */
export function getRateLimitStatus(result) {
    return typeof result?.status === 'number' ? result.status : 429;
}

/**
 * R11 phase D — shared synthetic fixtures for the allocation / request / waiting-list integration tests (real PostgreSQL, ada_r11d_*_test only).
 * Synthetic data only (fictitious organisations, example.test addresses). Every id carries the test's own prefix and timestamp.
 */
import { declareAdult } from './adult-age.mjs';

export const DAY = 86_400_000;

export const mkRes = () => ({ statusCode: 200, body: null, headers: {}, status(c) { this.statusCode = c; return this; }, json(d) { this.body = d; return this; }, send(d) { this.body = d; return this; },
  setHeader(k, v) { this.headers[k] = v; }, writeHead(c, h) { this.statusCode = c; Object.assign(this.headers, h || {}); return this; }, end(d) { if (d !== undefined) this.body = d; return this; } });

/** @param {string} prefix @param {number} ts */
export function ids(prefix, ts) {
  const S = (k) => ({ id: `${prefix}-${k}-${ts}`, slug: `${prefix}-${k}-slug-${ts}`, name: `Structure fictive ${prefix} ${k}` });
  const pro = (k, sid, extra = {}) => ({ id: `${prefix}-p${k}-${ts}`, email: `${prefix}-p${k}-${ts}@example.test`, sid, role: 'PRO', mfa: true, ...extra });
  const cit = (k) => ({ id: `${prefix}-c${k}-${ts}`, email: `${prefix}-c${k}-${ts}@example.test` });
  const svc = (k, sid) => `${prefix}-svc${k}-${sid.slice(prefix.length + 1, sid.length - String(ts).length - 1)}-${ts}`;
  return { S, pro, cit, svc };
}

/** @param {any} db @param {Function} sql @param {{ id: string, slug: string, name: string }} s @param {Array<{ id: string, name?: string, duration?: number, modes?: string[] }>} services @param {{ start?: string, end?: string, type?: string }} [o] */
export async function seedStructure(db, sql, s, services, o = {}) {
  await db.execute(sql`INSERT INTO "Structure" (id, nom, slug, type_structure, adresse, ville, code_postal, accessibilite_pmr, services, publics_accueillis, categories_aidees, statut, verification_status, "updatedAt", "createdAt")
    VALUES (${s.id}, ${s.name}, ${s.slug}, ${o.type || 'association'}, '1 rue Fictive', 'Strasbourg', '67000', false, '{}', '{}', '{}', 'actif', 'VERIFIED', NOW(), NOW())`);
  await db.execute(sql`INSERT INTO "StructureRdvSettings" (id, "structureId", "isPublished", "bookingMode", "contactPhone", "updatedAt") VALUES (${'set-' + s.id}, ${s.id}, true, 'BOTH', '03 00 00 00 00', NOW())`);
  for (let weekday = 0; weekday <= 6; weekday += 1) {
    await db.execute(sql`INSERT INTO "ProAvailabilityRule" (id, "structureId", weekday, "startTime", "endTime", timezone, "isActive", "updatedAt") VALUES (${`r-${s.id}-${weekday}`}, ${s.id}, ${weekday}, ${o.start || '09:00'}, ${o.end || '12:00'}, 'Europe/Paris', true, NOW())`);
  }
  for (const v of services) {
    await db.execute(sql`INSERT INTO "ProRdvService" (id, "structureId", name, "durationMinutes", "bufferBeforeMinutes", "bufferAfterMinutes", "isActive", modes, "updatedAt")
      VALUES (${v.id}, ${s.id}, ${v.name || 'Accueil social'}, ${v.duration || 30}, 0, 0, true, ${`{${(v.modes || ['IN_PERSON']).join(',')}}`}::text[], NOW())`);
  }
}

/** @param {any} db @param {Function} sql @param {Array<{ id: string, email: string, sid: string, role: string, mfa: boolean, name?: string, job?: string, schedule?: boolean }>} pros */
export async function seedPros(db, sql, pros) {
  for (const p of pros) {
    await db.execute(sql`INSERT INTO "ProUser" (id, email, password_hash, "structureId", role, status, mfa_enabled, "canManageSchedule", "updatedAt", "createdAt")
      VALUES (${p.id}, ${p.email}, 'x', ${p.sid}, ${p.role}, 'active', ${p.mfa}, ${p.schedule === true}, NOW(), NOW())`);
    if (p.name || p.job) await db.execute(sql`INSERT INTO "ProProfile" (id, "proUserId", "displayName", "jobTitle", "updatedAt") VALUES (${'pp-' + p.id}, ${p.id}, ${p.name || null}, ${p.job || null}, NOW())`);
  }
}

/** @param {any} db @param {Function} sql @param {Array<{ id: string, email: string }>} cits */
export async function seedCitizens(db, sql, cits) {
  for (const c of cits) await db.execute(sql`INSERT INTO "CitizenUser" (id, email, "passwordHash", "emailVerifiedAt", "updatedAt") VALUES (${c.id}, ${c.email}, 'x', NOW(), NOW())`);
  await declareAdult(db, sql, cits.map((c) => c.id));
}

/** writes a raw rdvBooking value (a test fixture, bypassing the settings route on purpose) @param {any} db @param {Function} sql @param {string} sid @param {unknown} cfg */
export async function setBooking(db, sql, sid, cfg) {
  await db.execute(sql`UPDATE "Structure" SET settings_json = jsonb_set(coalesce(settings_json, '{}'::jsonb), '{rdvBooking}', ${JSON.stringify(cfg)}::jsonb, true) WHERE id = ${sid}`);
}

/**
 * A client of the citizen handler and of pro handlers.
 * @param {{ rdv: Function, userAuth: any, auth: any }} m
 */
export function clients(m) {
  const cookie = (c) => m.userAuth.buildUserSessionCookie(m.userAuth.signUserSessionToken({ userId: c.id, email: c.email })).split(';')[0];
  const call = async (method, path, { body, query = {}, as } = {}) => {
    const res = mkRes();
    await m.rdv({ method, url: `/api/rdv/${path}${Object.keys(query).length ? `?${new URLSearchParams(query)}` : ''}`, query, body, headers: { host: 'localhost:3000', 'x-forwarded-proto': 'http', ...(as ? { cookie: cookie(as) } : {}) } }, res);
    return res;
  };
  const invoke = async (handler, who, { method = 'GET', url = '/api/pro/x', body, query = {} }) => {
    const r = mkRes();
    await handler({ method, url, query, body, headers: { host: 'x', authorization: `Bearer ${m.auth.signProToken({ id: who.id, email: who.email, structureId: who.sid, role: who.role }, { mfa: who.mfa !== false })}` } }, r);
    return r;
  };
  return { call, invoke, cookie };
}

/** 'YYYY-MM-DD' n days from now (UTC) @param {number} n */
export const day = (n) => new Date(Date.now() + n * DAY).toISOString().slice(0, 10);

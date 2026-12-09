// @ts-check
/**
 * R13 automated security test (09/12/2026, CONTROL/master/security/R13_PENTEST_2026-12-09.md, finding P2): a NUL character (U+0000) in a query name /
 * value or a JSON body cannot be stored or compared by PostgreSQL (« invalid byte sequence for encoding UTF8: 0x00 »). It reached the database and
 * surfaced as a 500 on several public routes (demarches, structures, actualites, ressources, dispositifs, institution/login). Refused here with 400
 * INVALID_CHARACTERS before the handler runs (no database access). Wired in api/routes.js INSIDE the capability and assisted-session gates, so a closed
 * route still answers 503 first. The six characters « \u0000 » written as text are not a NUL character and pass.
 */

const NUL = '\u0000';
const MAX_DEPTH = 32;

/** @param {unknown} req @returns {boolean} does a query name / value or the body (parsed or raw) hold a NUL character, at any depth (bounded walk) */
export function hasNulCharacter(req) {
  const r = /** @type {{ url?: unknown, query?: unknown, body?: unknown }} */ (req || {});
  try {
    const params = new URL(String(r.url || '/'), 'http://x').searchParams;
    for (const [k, v] of params) if (k.includes(NUL) || v.includes(NUL)) return true;
  } catch { /* an unparsable URL is the router's business */ }
  /** @type {Array<[unknown, number]>} */
  const stack = [[r.query, 0], [r.body, 0]];
  while (stack.length) {
    const [v, depth] = /** @type {[unknown, number]} */ (stack.pop());
    if (typeof v === 'string') { if (v.includes(NUL)) return true; continue; }
    if (v && typeof v === 'object' && depth < MAX_DEPTH) {
      for (const [k, x] of Object.entries(v)) { if (k.includes(NUL)) return true; stack.push([x, depth + 1]); }
    }
  }
  return false;
}

/**
 * Route wrapper (same shape as gateRoute / assistGateRoute): refuses a request holding a NUL character before the handler runs.
 * @template {{ handler: () => Promise<any> }} R @param {R} route @returns {R}
 */
export function inputGuardRoute(route) {
  const load = route.handler;
  const handler = async () => {
    const mod = await load();
    const inner = mod?.default || mod;
    if (typeof inner !== 'function') return mod;
    /** @param {any} req @param {any} res */
    const guarded = async (req, res) => {
      if (hasNulCharacter(req)) {
        res.setHeader?.('Cache-Control', 'no-store');
        return res.status(400).json({ error: 'INVALID_CHARACTERS', message: 'La requête contient un caractère non autorisé.' });
      }
      return inner(req, res);
    };
    return { ...mod, default: guarded };
  };
  // route introspection (tests, inventories) reads the loader's source to know which module a route serves — keep it visible
  handler.toString = () => String(load);
  return /** @type {R} */ ({ ...route, handler });
}

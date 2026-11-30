#!/usr/bin/env node
/**
 * Q05 / B16 (30/11/2026) — capacity RAMP of the public journeys against a DISPOSABLE LAB server, to find the first saturation point and its cause.
 * Complements scripts/load-budget.mjs (fixed number of browsing visitors with think time, compared with budgets): here each virtual user loops WITHOUT
 * pause (closed loop), and the number of users goes up step by step (e.g. 5 → 10 → 20 → 40 → 80 → 160). For every step: requests/s, p50 / p95 / p99,
 * errors (5xx / network), 429 and other refusals, per journey and in total. The saturation point is the first step where doubling the users no longer
 * adds throughput (gain < 10 %), or where the error share exceeds 1 %, or where the total p95 passes 1 s.
 *
 * LAB ONLY. The tool refuses any base that is not http on 127.0.0.1 / localhost / [::1], and the owner's LAB port 3000: it never measures Production or
 * www.accesdirectaide.fr. Its numbers describe ONE local Node process on this Mac with a local PostgreSQL — not Vercel (many instances, cold starts,
 * region) and not Neon (network latency, pooler, compute size). They are never Production capacity.
 *
 *   node scripts/load-ramp.mjs --base http://127.0.0.1:5173 [--steps 5,10,20,40,80,160] [--step-seconds 20] [--pid <server pid>] [--out report.json]
 *
 * Each request carries its own client address in X-Forwarded-For (a pool of 4096): the server (scripts/lab-server.mjs with LAB_LOAD_FORWARDED=1) then
 * counts the per-address limits per modelled visitor, so a 429 means a limit that real distinct visitors would also hit — the run reports it apart.
 * --pid samples the server process CPU (ps) once a second, to tell a CPU-bound process from a waiting one (database pool, I/O).
 */
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import { isMainModule } from './lib/is-main.mjs';

/** the public journeys a visitor really opens (pages = the SPA document or the record page rendered by the server; API = what those pages call) */
export const JOURNEYS = [
  { name: 'page accueil /', path: '/', weight: 2, kind: 'page' },
  { name: 'page /aides', path: '/aides', weight: 1, kind: 'page' },
  { name: 'page connexion /login', path: '/login', weight: 1, kind: 'page' },
  { name: 'page structure /structures/{slug}', path: '/structures/{slug}', weight: 2, kind: 'page' },
  { name: 'api santé', path: '/api/health', weight: 1, kind: 'api' },
  { name: 'api aides (20)', path: '/api/aides?limit=20', weight: 2, kind: 'api' },
  { name: 'api recherche aides « logement »', path: '/api/aides?q=logement&limit=10', weight: 2, kind: 'api' },
  { name: 'api annuaire (20)', path: '/api/structures?limit=20', weight: 2, kind: 'api' },
  { name: 'api annuaire recherche « logement »', path: '/api/structures?q=logement&limit=12', weight: 2, kind: 'api' },
  { name: 'api structure {slug}', path: '/api/structures/{slug}', weight: 2, kind: 'api' },
];

/** @param {string} base @returns {string | null} why the base is refused, or null */
export function labBaseRefusal(base) {
  let u; try { u = new URL(String(base || '')); } catch { return 'base is not a URL'; }
  if (u.protocol !== 'http:') return 'LAB only: plain http on loopback (an https base is a hosted site)';
  if (!['127.0.0.1', 'localhost', '[::1]'].includes(u.hostname)) return `LAB only: ${u.hostname} is not loopback (never Production or www)`;
  if (u.port === '3000' || u.port === '') return 'port 3000 (or none) is the owner LAB: start a disposable LAB server on another port (≥ 5173)';
  return null;
}

/** @param {number[]} xs @param {number} q */
export const quantile = (xs, q) => { if (!xs.length) return null; const s = [...xs].sort((a, b) => a - b); return Math.round(s[Math.min(s.length - 1, Math.floor(q * s.length))]); };

/**
 * The first saturated step: throughput gain < minGain while users grew, or error share > maxErrorShare, or p95 > maxP95.
 * @param {{ users: number, rps: number, p95: number | null, errorShare: number }[]} steps
 * @returns {{ index: number, users: number, reasons: string[] } | null}
 */
export function findSaturation(steps, { minGain = 0.1, maxErrorShare = 0.01, maxP95 = 1000 } = {}) {
  for (let i = 0; i < steps.length; i += 1) {
    const s = steps[i]; const reasons = [];
    if (s.errorShare > maxErrorShare) reasons.push(`errors ${(s.errorShare * 100).toFixed(1)} % > ${maxErrorShare * 100} %`);
    if (s.p95 !== null && s.p95 > maxP95) reasons.push(`p95 ${s.p95} ms > ${maxP95} ms`);
    if (i > 0 && s.users > steps[i - 1].users && steps[i - 1].rps > 0) {
      const gain = s.rps / steps[i - 1].rps - 1;
      if (gain < minGain) reasons.push(`throughput +${(gain * 100).toFixed(0)} % for ×${(s.users / steps[i - 1].users).toFixed(1)} users`);
    }
    if (reasons.length) return { index: i, users: s.users, reasons };
  }
  return null;
}

const arg = (n, d) => { const i = process.argv.indexOf(`--${n}`); return i > 0 ? process.argv[i + 1] : d; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function runStep(base, users, seconds, slugs, pid) {
  const plan = JOURNEYS.flatMap((j, i) => Array(j.weight).fill(i));
  const st = JOURNEYS.map(() => ({ lat: [], ok: 0, limited: 0, errors: 0, other: 0 }));
  const cpu = []; let sampling = true;
  const sampler = (async () => { while (pid && sampling) { try { cpu.push(Number(execFileSync('ps', ['-o', '%cpu=', '-p', String(pid)], { encoding: 'utf8' }).trim())); } catch { /* gone */ } await sleep(1000); } })();
  const stop = Date.now() + seconds * 1000; let n = 0;
  await Promise.all(Array.from({ length: users }, async (_, u) => {
    for (let k = u; Date.now() < stop; k += 1) {
      const i = plan[k % plan.length]; const j = JOURNEYS[i]; const s = st[i]; n += 1;
      const ip = `10.77.${(n >> 8) & 15}.${n & 255}`;
      const p = j.path.replace('{slug}', encodeURIComponent(slugs[(u * 7 + k) % slugs.length]));
      const t = performance.now();
      try {
        const r = await fetch(`${base}${p}`, { headers: { 'X-Forwarded-For': ip, Accept: j.kind === 'page' ? 'text/html' : 'application/json' } });
        await r.arrayBuffer(); const ms = performance.now() - t;
        if (r.status === 429) s.limited += 1; else if (r.status >= 500) s.errors += 1; else if (r.status < 400) { s.ok += 1; s.lat.push(ms); } else s.other += 1;
      } catch { s.errors += 1; }
    }
  }));
  sampling = false; await sampler;
  const rows = JOURNEYS.map((j, i) => { const s = st[i]; const total = s.ok + s.limited + s.errors + s.other;
    return { journey: j.name, path: j.path, requests: total, ok: s.ok, rateLimited: s.limited, otherRefusals: s.other, errors: s.errors, rps: Math.round((total / seconds) * 10) / 10, p50: quantile(s.lat, 0.5), p95: quantile(s.lat, 0.95), p99: quantile(s.lat, 0.99) }; });
  const all = st.flatMap((s) => s.lat); const total = rows.reduce((a, r) => a + r.requests, 0); const errors = rows.reduce((a, r) => a + r.errors, 0);
  return { users, seconds, requests: total, rps: Math.round((total / seconds) * 10) / 10, p50: quantile(all, 0.5), p95: quantile(all, 0.95), p99: quantile(all, 0.99),
    errors, errorShare: total ? errors / total : 0, rateLimited: rows.reduce((a, r) => a + r.rateLimited, 0), otherRefusals: rows.reduce((a, r) => a + r.otherRefusals, 0),
    serverCpuAvg: cpu.length ? Math.round(cpu.reduce((a, b) => a + b, 0) / cpu.length) : null, serverCpuMax: cpu.length ? Math.round(Math.max(...cpu)) : null, journeys: rows };
}

async function main() {
  const base = String(arg('base', '')).replace(/\/$/, '');
  const refusal = labBaseRefusal(base); if (refusal) { console.error(`load-ramp refused: ${refusal}`); process.exit(2); }
  const steps = String(arg('steps', '5,10,20,40,80,160')).split(',').map(Number).filter((x) => x > 0);
  const seconds = Number(arg('step-seconds', '20')); const pid = arg('pid', null);
  const health = await fetch(`${base}/api/health`).catch(() => null);
  if (!health?.ok) { console.error(`load-ramp: ${base}/api/health does not answer 200`); process.exit(2); }
  const list = await (await fetch(`${base}/api/structures?limit=50`)).json().catch(() => ({}));
  const slugs = (list.data || list.items || list.structures || []).map((s) => s.slug).filter(Boolean);
  if (!slugs.length) { console.error('load-ramp: no public structure to read'); process.exit(2); }
  const out = [];
  for (const users of steps) {
    const r = await runStep(base, users, seconds, slugs, pid); out.push(r);
    console.log(`${String(users).padStart(4)} users  ${String(r.rps).padStart(7)} req/s  p50 ${r.p50} ms  p95 ${r.p95} ms  p99 ${r.p99} ms  errors ${r.errors}  429 ${r.rateLimited}  other ${r.otherRefusals}  cpu ${r.serverCpuAvg ?? '-'}% (max ${r.serverCpuMax ?? '-'})`);
    await sleep(2000);
  }
  const saturation = findSaturation(out);
  const report = { kind: 'LAB_RESULT_NOT_PRODUCTION_CAPACITY', at: new Date().toISOString(), base: new URL(base).host, node: process.version, stepSeconds: seconds, structuresSampled: slugs.length, saturation, steps: out };
  console.log(saturation ? `saturation at ${saturation.users} users: ${saturation.reasons.join('; ')}` : 'no saturation within the steps');
  const file = arg('out', null); if (file) fs.writeFileSync(file, JSON.stringify(report, null, 1));
}
if (isMainModule(import.meta.url)) main();

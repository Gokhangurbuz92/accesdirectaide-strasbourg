#!/usr/bin/env node
/**
 * R11-E2 (CC:OPP-05) — writes data/rules/rights-rules-provenance.v1.json from the D11 register (api/lib/rulesProvenance.js), or checks it (--check).
 *   node scripts/rules-provenance.mjs            → (re)write the sidecar
 *   node scripts/rules-provenance.mjs --check    → exit 1 when the sidecar is stale or breaks an invariant (OWNER ≠ EXPERT, refs quoted by the register)
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildProvenance, provenanceViolations } from '../api/lib/rulesProvenance.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const REGISTER = path.join(ROOT, 'data/rules/rights-rules.v1.json');
export const SIDECAR = path.join(ROOT, 'data/rules/rights-rules-provenance.v1.json');

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const register = JSON.parse(fs.readFileSync(REGISTER, 'utf8'));
  const built = `${JSON.stringify(buildProvenance(register), null, 1)}\n`;
  if (process.argv.includes('--check')) {
    const current = fs.existsSync(SIDECAR) ? fs.readFileSync(SIDECAR, 'utf8') : '';
    const v = current ? provenanceViolations(register, JSON.parse(current)) : ['sidecar missing'];
    if (current !== built) v.push('sidecar differs from the register (run node scripts/rules-provenance.mjs)');
    process.stdout.write(v.length ? `${v.join('\n')}\n` : 'provenance OK\n');
    process.exit(v.length ? 1 : 0);
  }
  fs.writeFileSync(SIDECAR, built);
  process.stdout.write(`written ${path.relative(ROOT, SIDECAR)}\n`);
}

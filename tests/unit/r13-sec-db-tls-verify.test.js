/**
 * R13 security triage (Semgrep bypass-tls-verification): the operator database scripts verify the server certificate.
 * `rejectUnauthorized: false` let anyone on the path impersonate the database and read the connection password.
 */
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const ROOT = path.resolve(__dirname, '../..');
const SCRIPTS = ['scripts/cleanup-test-accounts.js', 'scripts/seed-test-accounts.js', 'scripts/test-db-development.cjs', 'scripts/test-db-production.cjs'];

describe('operator DB scripts keep TLS certificate verification on', () => {
  for (const rel of SCRIPTS) {
    it(rel, () => {
      const src = fs.readFileSync(path.join(ROOT, rel), 'utf8');
      expect(src).not.toMatch(/rejectUnauthorized\s*:\s*false/);
      expect(src).toMatch(/rejectUnauthorized\s*:\s*true/);
    });
  }
});

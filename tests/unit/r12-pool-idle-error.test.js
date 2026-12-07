// Sentry ACCESDIRECTAIDE-WEB-3 (07/12/2026, /api/cron/health-alert, pg/lib/client.js:177): Neon closed an idle pooled connection while the serverless
// instance was frozen; pg emitted 'error' on the Pool, which had no listener → uncaughtException (fatal). The pool must absorb idle-client errors.
import { describe, it, expect, vi } from 'vitest';
import { EventEmitter } from 'node:events';
import fs from 'node:fs';
import { attachPoolErrorHandler } from '../../src/db/pool-errors.js';

describe('pool idle-client error handling', () => {
  it('an idle-client error on the pool does not throw and is logged without the message text', () => {
    const pool = new EventEmitter();
    const log = vi.fn();
    attachPoolErrorHandler(pool, log);
    const err = Object.assign(new Error('Connection terminated unexpectedly SECRET-REQUEST-DATA'), { code: 'ECONNRESET' });
    expect(() => pool.emit('error', err)).not.toThrow();
    expect(log).toHaveBeenCalledTimes(1);
    const line = String(log.mock.calls[0][0]);
    expect(line).toContain('[db] idle client error');
    expect(line).toContain('ECONNRESET');
    expect(line).not.toContain('SECRET-REQUEST-DATA');
  });
  it('without the handler the same emit throws (the defect)', () => {
    expect(() => new EventEmitter().emit('error', new Error('x'))).toThrow();
  });
  it('the runtime pool and the HDS pool attach the handler', () => {
    expect(fs.readFileSync('src/db/index.ts', 'utf8')).toMatch(/attachPoolErrorHandler\(pool/);
    expect(fs.readFileSync('services/hds/src/db.js', 'utf8')).toMatch(/pool\.on\('error'/);
  });
});

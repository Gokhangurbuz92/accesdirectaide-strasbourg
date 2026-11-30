// Q05 / B16 — DB_POOL_MAX: bounded override of the pool size, default unchanged
import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import { poolMax, DEFAULT_POOL_MAX } from '../../src/db/pool-size.js';

describe('poolMax', () => {
  it('defaults to 5', () => { expect(DEFAULT_POOL_MAX).toBe(5); expect(poolMax({})).toBe(5); });
  it.each([['1', 1], ['10', 10], ['20', 20], [' 8 ', 8]])('accepts %s', (v, n) => { expect(poolMax({ DB_POOL_MAX: v })).toBe(n); });
  it.each(['0', '21', '500', '-3', '7.5', 'dix', ''])('keeps the default for %s', (v) => { expect(poolMax({ DB_POOL_MAX: v })).toBe(5); });
  it('the pool uses it (no hard-coded size left)', () => {
    const src = fs.readFileSync('src/db/index.ts', 'utf8');
    expect(src).toMatch(/max: poolMax\(process\.env\)/); expect(src).not.toMatch(/max: 5,/);
  });
});

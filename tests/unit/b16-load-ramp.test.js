// Q05 / B16 — the LAB ramp tool never measures Production / www / the owner LAB, and finds the first saturated step
import { describe, expect, it } from 'vitest';
import { findSaturation, labBaseRefusal, quantile, JOURNEYS } from '../../scripts/load-ramp.mjs';

describe('load-ramp: LAB-only target', () => {
  it.each(['https://www.accesdirectaide.fr', 'http://www.accesdirectaide.fr', 'https://127.0.0.1:5173', 'http://10.0.0.5:5173', 'http://127.0.0.1:3000', 'http://localhost', 'nope'])('refuses %s', (b) => {
    expect(labBaseRefusal(b)).toBeTruthy();
  });
  it.each(['http://127.0.0.1:5173', 'http://localhost:5187', 'http://[::1]:5190'])('accepts %s', (b) => { expect(labBaseRefusal(b)).toBeNull(); });
});

describe('load-ramp: saturation', () => {
  const step = (users, rps, p95 = 50, errorShare = 0) => ({ users, rps, p95, errorShare });
  it('flags the first step where doubling the users adds < 10 % throughput', () => {
    expect(findSaturation([step(2, 50), step(5, 70), step(10, 67), step(20, 69)])).toMatchObject({ index: 2, users: 10 });
  });
  it('flags errors above 1 % and p95 above 1 s', () => {
    expect(findSaturation([step(2, 50), step(4, 99, 50, 0.02)])?.reasons[0]).toMatch(/errors/);
    expect(findSaturation([step(2, 50), step(4, 99, 1500)])?.reasons[0]).toMatch(/p95/);
  });
  it('null when every step scales', () => { expect(findSaturation([step(2, 50), step(4, 98), step(8, 190)])).toBeNull(); });
  it('quantile and journeys', () => {
    expect(quantile([], 0.5)).toBeNull(); expect(quantile([1, 2, 3, 4], 0.5)).toBe(3);
    expect(JOURNEYS.every((j) => j.path.startsWith('/'))).toBe(true);
  });
});

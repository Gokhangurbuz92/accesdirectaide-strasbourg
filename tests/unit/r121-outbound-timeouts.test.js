// D3-§29-01 integrations audit (07/12/2026): every outbound fetch in the API must carry a time limit (signal / AbortSignal.timeout / AbortController),
// or delegate to a wrapper that sets one. Allow-list = call sites whose wrapper adds the signal itself (checked by hand, reasons below).
import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';

const ALLOW = new Set([
  'api/_services/rdv-calendar-busy.js:defaultFetch',   // call() passes an AbortController signal (REQUEST_TIMEOUT_MS) into the init
  'api/_services/link-check.js:counted',               // runLinkCheck passes its own timeoutMs signal into every counted() init
]);
const files = (d) => fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => e.isDirectory() ? files(path.join(d, e.name)) : /\.(m?js|ts)$/.test(e.name) && !/test|\.d\.ts$/.test(e.name) ? [path.join(d, e.name)] : []);

describe('outbound HTTP calls are time-bounded', () => {
  it('no bare fetch without a signal within its call', () => {
    const bad = [];
    for (const f of files('api')) {
      const lines = fs.readFileSync(f, 'utf8').split('\n');
      lines.forEach((l, i) => {
        if (!/(await fetch\(|= fetch\(|await fetchImpl\(|await this\._fetchImpl\()/.test(l)) return;
        const win = lines.slice(Math.max(0, i - 3), i + 12).join('\n');
        if (/signal|timeout|Timeout/.test(win)) return;
        const fn = (lines.slice(Math.max(0, i - 3), i + 1).join(' ').match(/const (\w+) = (?:async )?\(/) || [])[1];
        if (fn && ALLOW.has(`${f}:${fn}`)) return;
        bad.push(`${f}:${i + 1}`);
      });
    }
    expect(bad).toEqual([]);
  });
});

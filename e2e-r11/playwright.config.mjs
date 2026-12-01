// R11 UX / accessibility review: runs e2e-r11/r11-surfaces.spec.mjs against an ALREADY served synthetic LAB (e2e-r11/run-lab.sh starts and stops it):
// the built app + the real API on 127.0.0.1 (R11UX_BASE, default :4175), never port 3000, never Production. Chromium (bundled, or R11UX_CHANNEL=chrome).
import { defineConfig, devices } from '@playwright/test';
if (/:3000\b/.test(String(process.env.R11UX_BASE || ''))) throw new Error('port 3000 is the owner LAB');
export default defineConfig({
  testDir: '.', testMatch: /r11-surfaces\.spec\.mjs$/, fullyParallel: true, workers: Number(process.env.R11UX_WORKERS || 3), retries: 0, timeout: 240000, reporter: 'list',
  outputDir: process.env.R11UX_OUT ? `${process.env.R11UX_OUT}/pw-output` : '../test-results/r11-ux/pw-output',
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'], ...(process.env.R11UX_CHANNEL ? { channel: process.env.R11UX_CHANNEL } : {}) } }],
});

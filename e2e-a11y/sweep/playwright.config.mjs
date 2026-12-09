// R13 RGAA sweep: runs e2e-a11y/sweep/rgaa-sweep.pw.mjs against the LAB server started by e2e-a11y/sweep/run.sh (127.0.0.1, never :3000).
// Not *.spec / *.test: the unit runner and the CI a11y slice never collect it.
import { defineConfig, devices } from '@playwright/test';
export default defineConfig({ testDir: '.', testMatch: /rgaa-sweep\.pw\.mjs/, workers: 1, retries: 0, timeout: 6 * 3600 * 1000, reporter: 'list', outputDir: '../../test-results/rgaa-sweep',
  use: { actionTimeout: 15000, navigationTimeout: 30000, serviceWorkers: 'block' },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'], ...(process.env.A11Y_CHANNEL ? { channel: process.env.A11Y_CHANNEL } : {}), locale: 'fr-FR' } }] });

// @vitest-environment jsdom
/**
 * R11-F (D4 § 8) — the « Vue d'ensemble des opérations » block renders the server's six states as they are (UNKNOWN stays « Inconnu », never green),
 * says where backups are watched, lists next actions, and shows a readable error instead of an empty « healthy » page when the overview cannot be read.
 */
import '@testing-library/jest-dom/vitest';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import { createElement } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';

const api = vi.hoisted(() => ({ apiClient: { admin: { k5: vi.fn() } } }));
vi.mock('@/api/client', () => api);
import OpsOverview from '../../src/pages/admin/OpsOverview.jsx';

afterEach(() => { cleanup(); vi.clearAllMocks(); });

const overview = {
  checkedAt: '2026-12-01T12:00:00.000Z', overall: 'UNKNOWN', release: { sha: 'abcdef012345', environment: 'preview' },
  platform: { database: { state: 'HEALTHY', durationMs: 4 }, kv: { state: 'HEALTHY' } },
  heartbeat: { state: 'UNKNOWN', reason: 'HEARTBEAT_STALE', lastRunAt: '2026-12-01T06:07:00.000Z' }, security: { state: 'UNKNOWN' },
  alerts: { state: 'HEALTHY', last24h: 0 }, backups: { state: 'UNKNOWN' }, incidents: { state: 'UNKNOWN' },
  quotas: { mail: { state: 'DEGRADED', today: 160, dailyLimit: 200, month: 900, monthlyLimit: 6000 }, consoleOnly: [] },
  support: { state: 'HEALTHY', open: 1, oldestOpenHours: 3 }, reviewQueue: { state: 'HEALTHY', openP1: 0 },
  jobs: [{ job: 'partner-outbox', state: 'UNAVAILABLE', lastStatus: 'interrupted', lastRunAt: '2026-12-01T11:41:00.000Z', lastDurationMs: null }, { job: 'ingest-aids', state: 'DISABLED', lastStatus: null }],
  jobsRead: true, nextActions: [{ item: 'heartbeat', state: 'UNKNOWN', runbook: 'docs/ops/RUNBOOK_INDEX.md#rb-job' }, { item: 'backups', state: 'UNKNOWN', runbook: 'docs/ops/BACKUP_AND_DR.md' }],
};

describe('R11-F operations overview block', () => {
  it('shows the six states as given, never green for UNKNOWN', async () => {
    api.apiClient.admin.k5.mockResolvedValueOnce(overview);
    render(createElement(OpsOverview));
    await waitFor(() => expect(screen.getByTestId('ops-overall')).toBeInTheDocument());
    expect(api.apiClient.admin.k5).toHaveBeenCalledWith('ops-overview');
    expect(screen.getByTestId('ops-overall')).toHaveTextContent('Inconnu');
    expect(screen.getByTestId('ops-heartbeat')).toHaveAttribute('data-state', 'UNKNOWN');
    expect(screen.getByTestId('ops-heartbeat').className).not.toMatch(/emerald/);
    expect(screen.getByTestId('ops-backups')).toHaveTextContent('Inconnu');
    expect(screen.getByText(/Healthchecks\.io/)).toBeInTheDocument();
    expect(screen.getByTestId('ops-mail')).toHaveTextContent('Dégradé');
    expect(screen.getByText(/aujourd’hui 160 \/ 200/)).toBeInTheDocument();
    expect(screen.getAllByTestId('ops-job').map((r) => r.getAttribute('data-state'))).toEqual(['UNAVAILABLE', 'DISABLED']);
    expect(screen.getByTestId('ops-next-actions')).toHaveTextContent('docs/ops/BACKUP_AND_DR.md');
    expect(screen.getByTestId('ops-release')).toHaveTextContent('abcdef012345');
  });
  it('an overview that cannot be read says so (no block of « healthy » rows)', async () => {
    api.apiClient.admin.k5.mockRejectedValueOnce(Object.assign(new Error('x'), { status: 403, payload: {} }));
    render(createElement(OpsOverview));
    await waitFor(() => expect(screen.getByTestId('ops-overview-error')).toBeInTheDocument());
    expect(screen.queryByTestId('ops-overall')).toBeNull();
  });
});

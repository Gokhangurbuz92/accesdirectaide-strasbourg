// @vitest-environment jsdom
/**
 * R12.1 D3-M07 / D1-§6-09 — the notification centre shows one line per kind and page (with its count) when the server groups items, and the
 * « Messages discrets » card offers the night-nudges choice (quiet hours on by default).
 */
import '@testing-library/jest-dom/vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { createElement as h } from 'react';
import { MemoryRouter } from 'react-router-dom';
import axe from 'axe-core';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const api = vi.hoisted(() => ({ notifications: vi.fn(), markNotificationsRead: vi.fn(), privacyPrefs: vi.fn(), setPrivacyPref: vi.fn() }));
vi.mock('../../src/lib/citizenApi.js', () => ({ citizenApi: api, CitizenApiError: class extends Error {} }));

import NotificationCenter from '../../src/components/account/NotificationCenter.jsx';
import DiscreetNoticesToggle from '../../src/components/account/DiscreetNoticesToggle.jsx';

const wrap = (el) => render(h(MemoryRouter, null, el));
const tick = (ms = 20) => act(async () => { await new Promise((r) => setTimeout(r, ms)); });

beforeEach(() => { Object.values(api).forEach((f) => f.mockReset()); });
afterEach(() => cleanup());

describe('notification centre grouping', () => {
  it('one line per group, with its count; the unread badge counts items', async () => {
    api.notifications.mockResolvedValue({
      notifications: [
        { id: 'a', kind: 'MESSAGE_FROM_STRUCTURE', link: '/compte/messages/c1', at: '2026-12-07T10:00:00.000Z', unread: true },
        { id: 'b', kind: 'MESSAGE_FROM_STRUCTURE', link: '/compte/messages/c1', at: '2026-12-07T09:00:00.000Z', unread: true },
        { id: 'c', kind: 'DOCUMENT_EXPIRING', link: '/compte/coffre', at: '2026-12-06T10:00:00.000Z', unread: false },
      ],
      groups: [
        { kind: 'MESSAGE_FROM_STRUCTURE', link: '/compte/messages/c1', count: 2, unread: 2, latestAt: '2026-12-07T10:00:00.000Z', ids: ['a', 'b'] },
        { kind: 'DOCUMENT_EXPIRING', link: '/compte/coffre', count: 1, unread: 0, latestAt: '2026-12-06T10:00:00.000Z', ids: ['c'] },
      ],
      unread: 2,
    });
    const { container } = wrap(h('main', null, h(NotificationCenter)));
    await tick();
    expect(screen.getAllByTestId('notification-item')).toHaveLength(2);
    expect(screen.getAllByTestId('notification-count')).toHaveLength(1);
    expect(screen.getByTestId('notification-count')).toHaveTextContent('2 notifications');
    expect(screen.getByTestId('notifications-unread')).toHaveTextContent('2');
    const res = await axe.run(container, { rules: { 'color-contrast': { enabled: false } } });
    expect(res.violations).toEqual([]);
  });

  it('without groups (older server) one line per item, as before', async () => {
    api.notifications.mockResolvedValue({ notifications: [
      { id: 'a', kind: 'MESSAGE_FROM_STRUCTURE', link: '/compte/messages/c1', at: '2026-12-07T10:00:00.000Z', unread: false },
      { id: 'b', kind: 'MESSAGE_FROM_STRUCTURE', link: '/compte/messages/c1', at: '2026-12-07T09:00:00.000Z', unread: false },
    ], unread: 0 });
    wrap(h(NotificationCenter));
    await tick();
    expect(screen.getAllByTestId('notification-item')).toHaveLength(2);
    expect(screen.queryByTestId('notification-count')).toBeNull();
  });
});

describe('night nudges choice', () => {
  it('off by default (quiet hours apply); switching it sends night_nudges', async () => {
    api.privacyPrefs.mockResolvedValue({ privacy: { neutralNotices: false, situationRecheck: false, situationRecheckOffered: false, nightNudges: false } });
    api.setPrivacyPref.mockResolvedValue({ privacy: { neutralNotices: false, nightNudges: true } });
    wrap(h(DiscreetNoticesToggle));
    await tick();
    const box = screen.getByTestId('night-nudges-toggle');
    expect(box).not.toBeChecked();
    expect(screen.getByTestId('discreet-notices')).toHaveTextContent('entre 21 h et 8 h');
    fireEvent.click(box);
    await tick();
    expect(api.setPrivacyPref).toHaveBeenCalledWith('night_nudges', true);
    expect(screen.getByTestId('night-nudges-toggle')).toBeChecked();
    expect(screen.getByTestId('discreet-notices-toggle')).not.toBeChecked();
  });
});

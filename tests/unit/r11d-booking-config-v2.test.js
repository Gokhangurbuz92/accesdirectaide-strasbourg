/**
 * R11 phase D — booking configuration v2 (api/_services/rdv-booking-config.js): lazy, pure migration of the stored JSON (never written back on read),
 * the exact v1 meaning kept (empty service list = every service; public choice coupled to team choice), the v2 decoupling and explicit service scope.
 * Register: D2-§2-04/05/06/07, D2-§3-04; audit AUD-005, AUD-010.
 */
import { describe, expect, it } from 'vitest';
import {
  allocationV2, confirmationModeFor, defaultBookingConfig, memberServes, migrateBookingConfig, nominativeChoice, parseBookingConfig, previousChoice,
  serviceScopeRefusal, unconfirmedServiceScopes,
} from '../../api/_services/rdv-booking-config.js';

const V1 = Object.freeze({ v: 1, confirmation: 'APPROVAL', services: { s1: { confirmation: 'DIRECT' } },
  team: { enabled: true, members: { p1: { bookable: true, selectable: true, serviceIds: [] }, p2: { bookable: true, selectable: false, serviceIds: ['s1'] } } } });

describe('migrateBookingConfig (pure, lazy)', () => {
  it('nothing / garbage → v2 defaults with the R42 defaults (Mode A, no team, LEGACY engine, public choice coupled)', () => {
    for (const raw of [null, undefined, 'x', 3, [], {}]) {
      const { config, from } = migrateBookingConfig(raw);
      expect(config.v).toBe(2);
      expect([config.confirmation, config.team.enabled, config.allocation.engine, config.publicChoice.nominative, config.publicChoice.previous]).toEqual(['DIRECT', false, 'LEGACY', null, null]);
      expect(from === 0 || from === 1).toBe(true);
    }
  });

  it('a v1 value keeps its exact meaning: same members, same confirmation, empty list = every service, named choice and « previous » follow team.enabled', () => {
    const before = JSON.stringify(V1);
    const { config, from } = migrateBookingConfig(V1);
    expect(JSON.stringify(V1)).toBe(before);   // the input is never mutated
    expect(from).toBe(1);
    expect(config.team.members.p1).toEqual({ bookable: true, selectable: true, serviceIds: [] });
    expect(config.team.members.p2).toEqual({ bookable: true, selectable: false, serviceIds: ['s1'] });
    expect(confirmationModeFor(config, 's1')).toBe('DIRECT');
    expect(confirmationModeFor(config, 's2')).toBe('APPROVAL');
    expect(config.allocation).toEqual({ engine: 'LEGACY', continuity: false, waitlist: false, offerHours: 48 });
    expect(allocationV2(config)).toBe(false);
    expect(serviceScopeRefusal(config, config.team.members.p1, 'anything')).toBeNull();   // LEGACY: empty = every service (documented)
    expect(memberServes(config.team.members.p1, 'anything')).toBe(true);
    expect([nominativeChoice(config), previousChoice(config)]).toEqual([true, true]);
    const off = parseBookingConfig({ ...V1, team: { ...V1.team, enabled: false } });
    expect([nominativeChoice(off), previousChoice(off)]).toEqual([false, false]);
  });

  it('a v1 value never gains v2 fields (nothing is invented), even if stray keys are present', () => {
    const { config } = migrateBookingConfig({ ...V1, allocation: { engine: 'V2' }, publicChoice: { nominative: false },
      team: { enabled: true, members: { p1: { bookable: true, serviceIds: [], allServices: true, capacity: { minutesPerWeek: 600 } } } } });
    expect(config.allocation.engine).toBe('LEGACY');
    expect(config.publicChoice).toEqual({ nominative: null, previous: null });
    expect(config.team.members.p1).toEqual({ bookable: true, selectable: false, serviceIds: [] });
  });

  it('a v2 value round-trips and decouples allocation from the public choice', () => {
    const raw = { v: 2, confirmation: 'DIRECT', services: { s1: { requiredFunctions: ['social.worker', 'Bad Code'], resources: [{ kind: 'ROOM', units: 1 }, { kind: 'SPACESHIP' }], external: ['org-1', 'bad id!'] } },
      team: { enabled: true, members: { p1: { bookable: true, selectable: true, serviceIds: [], allServices: true, modes: ['VIDEO', 'TELEPATHY'], capacity: { minutesPerWeek: 900, appointmentsPerDay: 0, appointmentsPerWeek: 20 } } } },
      allocation: { engine: 'V2', continuity: true, waitlist: true, offerHours: 24 }, publicChoice: { nominative: false, previous: true } };
    const c = parseBookingConfig(raw);
    expect(c.services.s1).toEqual({ requiredFunctions: ['social.worker'], resources: [{ kind: 'ROOM', units: 1 }], external: ['org-1'] });
    expect(c.team.members.p1).toEqual({ bookable: true, selectable: true, serviceIds: [], allServices: true, modes: ['VIDEO'], capacity: { minutesPerWeek: 900, appointmentsPerWeek: 20 } });
    expect(c.allocation).toEqual({ engine: 'V2', continuity: true, waitlist: true, offerHours: 24 });
    expect(allocationV2(c)).toBe(true);
    expect(nominativeChoice(c)).toBe(false);   // team allocation ON, named choice OFF: decoupled
    expect(previousChoice(c)).toBe(true);
    expect(parseBookingConfig(JSON.parse(JSON.stringify(c)))).toEqual(c);
  });

  it('V2 engine: an empty service list means NO service unless « every service » was confirmed; an explicit list is honoured', () => {
    const c = parseBookingConfig({ v: 2, team: { enabled: true, members: { a: { bookable: true, serviceIds: [] }, b: { bookable: true, serviceIds: [], allServices: true }, c: { bookable: true, serviceIds: ['s1'] } } },
      allocation: { engine: 'V2' } });
    expect(serviceScopeRefusal(c, c.team.members.a, 's1')).toBe('SERVICE_SCOPE_UNCONFIRMED');
    expect(serviceScopeRefusal(c, c.team.members.b, 's1')).toBeNull();
    expect(serviceScopeRefusal(c, c.team.members.c, 's1')).toBeNull();
    expect(serviceScopeRefusal(c, c.team.members.c, 's2')).toBe('SERVICE_NOT_AUTHORISED');
    expect(unconfirmedServiceScopes(c)).toEqual(['a']);
  });

  it('the opt-in guard lists exactly the members whose meaning would change (bookable, empty, unconfirmed)', () => {
    const c = parseBookingConfig({ ...V1, team: { enabled: true, members: { ...V1.team.members, p3: { bookable: false, serviceIds: [] } } } });
    expect(unconfirmedServiceScopes(c)).toEqual(['p1']);
  });

  it('defaults are fresh objects (no shared mutable state between reads)', () => {
    const a = defaultBookingConfig(); a.team.members.x = { bookable: true, selectable: false, serviceIds: [] };
    expect(defaultBookingConfig().team.members).toEqual({});
  });
});

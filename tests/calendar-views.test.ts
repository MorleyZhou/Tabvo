import { describe, expect, it } from 'vitest';
import {
  browseItemId,
  defaultDraftRange,
  draftItemId,
  eventsOnDate,
  groupOverlappingEvents,
  moveViewDate,
  rangeDates,
  readCalendarDestination,
  resolveBrowseContext,
} from '../src/widgets/calendar/views';
describe('calendar ranges, selections and overlapping schedules', () => {
  it('retains browsing context only within the same linked session and resets a new event session', () => {
    const previous = {
      session: 'source-a:token-a',
      date: '2026-11-12',
      view: 'week' as const,
      calendarId: 'calendar-a',
    };
    const config = { calendarId: null, view: 'day' as const };
    expect(
      resolveBrowseContext(
        previous,
        previous.session,
        { kind: 'event', id: 'event-a' },
        config,
        '2026-12-04',
        '2026-12-08',
      ),
    ).toEqual(previous);
    expect(
      resolveBrowseContext(
        previous,
        'source-b:token-b',
        { kind: 'event', id: 'event-b' },
        config,
        '2026-12-04',
        '2026-12-08',
      ),
    ).toEqual({ session: 'source-b:token-b', date: '2026-12-08', view: 'day', calendarId: null });
  });
  it('carries a chosen draft view across its fresh token while preserving bound calendar limits', () => {
    const draft = readCalendarDestination(draftItemId('2026-12-20', '14:30', 'calendar-a', 'week'));
    expect(
      resolveBrowseContext(
        undefined,
        'new-token',
        draft,
        { calendarId: null, view: 'month' },
        '2026-12-04',
      ),
    ).toEqual({ session: 'new-token', date: '2026-12-20', view: 'week', calendarId: 'calendar-a' });
    expect(
      resolveBrowseContext(
        undefined,
        'bound-token',
        draft,
        { calendarId: 'calendar-b', view: 'month' },
        '2026-12-04',
      ).calendarId,
    ).toBe('calendar-b');
  });
  it('navigates by the selected range and clamps month changes without overflowing dates', () => {
    expect(moveViewDate('2026-01-31', 'month', 1)).toBe('2026-02-28');
    expect(moveViewDate('2028-01-31', 'month', 1)).toBe('2028-02-29');
    expect(moveViewDate('2026-12-30', 'week', 1)).toBe('2027-01-06');
    expect(rangeDates('2026-12-06', 'week')).toEqual([
      '2026-11-30',
      '2026-12-01',
      '2026-12-02',
      '2026-12-03',
      '2026-12-04',
      '2026-12-05',
      '2026-12-06',
    ]);
    expect(rangeDates('9999-12-31', 'week').at(-1)).toBe('9999-12-31');
    expect(() => moveViewDate('0001-01-01', 'day', -1)).toThrow();
  });
  it('keeps scope, chosen date and chosen time in lightweight generic route identifiers', () => {
    expect(readCalendarDestination(browseItemId('week', '2026-12-04', 'work-calendar'))).toEqual({
      kind: 'browse',
      date: '2026-12-04',
      view: 'week',
      calendarId: 'work-calendar',
    });
    expect(readCalendarDestination(draftItemId('2026-12-04', '14:30', 'work-calendar'))).toEqual({
      kind: 'draft',
      date: '2026-12-04',
      time: '14:30',
      calendarId: 'work-calendar',
    });
    expect(readCalendarDestination(draftItemId('2026-12-04'))).toEqual({
      kind: 'draft',
      date: '2026-12-04',
    });
    expect(readCalendarDestination('day-2026-12-04')).toMatchObject({
      kind: 'browse',
      date: '2026-12-04',
      view: 'day',
    });
    expect(readCalendarDestination('event-a')).toEqual({ kind: 'event', id: 'event-a' });
    expect(() => draftItemId('2026-12-04', '24:00')).toThrow();
  });
  it('creates drafts for the selected calendar date and slot instead of an unrelated fixed morning', () => {
    const now = new Date('2026-12-04T07:17:00Z');
    expect(defaultDraftRange('2026-12-20', now, 'Asia/Tokyo')).toMatchObject({
      allDay: true,
      startDate: '2026-12-20',
      startTime: '2026-12-20T16:30',
      endTime: '2026-12-20T17:30',
    });
    expect(defaultDraftRange('2026-12-20', now, 'UTC', '23:30')).toMatchObject({
      allDay: false,
      startTime: '2026-12-20T23:30',
      endTime: '2026-12-21T00:30',
    });
  });
  it('groups connected overlaps, measures actual concurrency and keeps touching intervals separate', () => {
    const item = (id: string, start: string, end: string) => ({
      id,
      allDay: false,
      start: '2026-12-04T' + start + ':00Z',
      end: '2026-12-04T' + end + ':00Z',
    });
    const events = [
      item('c', '10:15', '11:00'),
      item('a', '09:00', '10:00'),
      item('b', '09:30', '10:30'),
      item('d', '11:00', '12:00'),
    ];
    const before = structuredClone(events);
    const groups = groupOverlappingEvents(events);
    expect(groups.map((group) => group.events.map((event) => event.id))).toEqual([
      ['a', 'b', 'c'],
      ['d'],
    ]);
    expect(groups.map((group) => group.concurrent)).toEqual([2, 1]);
    expect(events).toEqual(before);
    expect(
      groupOverlappingEvents([{ id: 'all', allDay: true, start: '2026-12-04', end: '2026-12-05' }]),
    ).toEqual([]);
  });
  it('keeps all-day boundaries and timed midnight exclusivity while selecting a day', () => {
    const events = [
      { id: 'all', allDay: true, start: '2026-12-03', end: '2026-12-05' },
      { id: 'timed', allDay: false, start: '2026-12-04T15:00:00Z', end: '2026-12-04T16:00:00Z' },
    ];
    expect(eventsOnDate(events, '2026-12-04', 'Asia/Shanghai').map((event) => event.id)).toEqual([
      'all',
      'timed',
    ]);
    expect(eventsOnDate(events, '2026-12-05', 'Asia/Shanghai')).toEqual([]);
  });
});

import { describe, expect, it } from 'vitest';
import {
  addDateDays,
  calendarDate,
  eventOnDay,
  eventRangeLabel,
  instantChoice,
  isCalendarDate,
  monthDays,
  shiftMonth,
  wallTimeAt,
  wallTimeCandidates,
  wallTimeToUTC,
} from '../src/widgets/calendar/dates';
describe('calendar dates and IANA wall-clock conversion', () => {
  it('uses Gregorian date arithmetic without interpreting years 1–99 as 1900–1999', () => {
    expect(isCalendarDate('0001-01-01')).toBe(true);
    expect(isCalendarDate('1900-02-29')).toBe(false);
    expect(isCalendarDate('2000-02-29')).toBe(true);
    expect(addDateDays('0099-12-31', 1)).toBe('0100-01-01');
    expect(addDateDays('2028-03-01', -1)).toBe('2028-02-29');
    expect(shiftMonth('2026-12', 1)).toBe('2027-01');
    expect(wallTimeCandidates('0001-01-01T00:00', 'UTC')).toEqual(['0001-01-01T00:00:00.000Z']);
    expect(wallTimeCandidates('9999-12-31T23:59', 'UTC')).toEqual(['9999-12-31T23:59:00.000Z']);
  });
  it('creates a Monday-first six-week month including leap days', () => {
    const march = monthDays('2026-03');
    expect(march).toHaveLength(42);
    expect(march[0]?.date).toBe('2026-02-23');
    expect(march[6]?.date).toBe('2026-03-01');
    expect(monthDays('2028-02').filter((day) => day.current)).toHaveLength(29);
  });
  it('keeps all-day ranges independent of time zones and excludes their end date', () => {
    const event = { allDay: true, start: '2026-12-01', end: '2026-12-04' };
    for (const zone of ['Pacific/Honolulu', 'Pacific/Kiritimati']) {
      expect(eventOnDay(event, '2026-12-01', zone)).toBe(true);
      expect(eventOnDay(event, '2026-12-03', zone)).toBe(true);
      expect(eventOnDay(event, '2026-12-04', zone)).toBe(false);
    }
    expect(eventRangeLabel(event, 'UTC', 'en')).toContain('2026-12-01 – 2026-12-03');
  });
  it('marks only the occupied local dates of a 23-hour event ending exactly at midnight', () => {
    const event = {
      allDay: false,
      start: '2026-03-08T05:00:00.000Z',
      end: '2026-03-09T04:00:00.000Z',
    };
    expect(eventOnDay(event, '2026-03-08', 'America/New_York')).toBe(true);
    expect(eventOnDay(event, '2026-03-09', 'America/New_York')).toBe(false);
    expect(calendarDate(new Date('2026-01-01T00:00:00Z'), 'Pacific/Honolulu')).toBe('2025-12-31');
  });
  it('rejects a skipped spring time rather than silently shifting the appointment', () => {
    expect(wallTimeCandidates('2026-03-08T02:30', 'America/New_York')).toEqual([]);
    expect(() => wallTimeToUTC('2026-03-08T02:30', 'America/New_York')).toThrow('不存在');
  });
  it('requires an explicit choice for the two occurrences of an autumn wall time', () => {
    expect(wallTimeCandidates('2026-11-01T01:30', 'America/New_York')).toEqual([
      '2026-11-01T05:30:00.000Z',
      '2026-11-01T06:30:00.000Z',
    ]);
    expect(() => wallTimeToUTC('2026-11-01T01:30', 'America/New_York')).toThrow('重复');
    expect(wallTimeToUTC('2026-11-01T01:30', 'America/New_York', 'earlier')).toBe(
      '2026-11-01T05:30:00.000Z',
    );
    expect(wallTimeToUTC('2026-11-01T01:30', 'America/New_York', 'later')).toBe(
      '2026-11-01T06:30:00.000Z',
    );
    expect(instantChoice('2026-11-01T06:30:45Z', 'America/New_York')).toBe('later');
    expect(instantChoice('2026-01-01T12:00:00Z', 'UTC')).toBe('reject');
  });
  it('handles half-hour changes, fractional UTC offsets and a skipped entire calendar day', () => {
    expect(wallTimeCandidates('2026-04-05T01:45', 'Australia/Lord_Howe')).toEqual([
      '2026-04-04T14:45:00.000Z',
      '2026-04-04T15:15:00.000Z',
    ]);
    expect(wallTimeToUTC('2026-01-01T09:00', 'Asia/Kathmandu')).toBe('2026-01-01T03:15:00.000Z');
    expect(wallTimeCandidates('2011-12-30T12:00', 'Pacific/Apia')).toEqual([]);
    expect(wallTimeAt(new Date('2026-01-01T03:15:00Z'), 'Asia/Kathmandu')).toBe('2026-01-01T09:00');
  });
  it.each(['2026-02-30T10:00', '2026-01-01T24:00', '2026-01-01T09:60', 'invalid'])(
    'rejects invalid wall input %s',
    (value) => expect(() => wallTimeToUTC(value, 'UTC')).toThrow(),
  );
});

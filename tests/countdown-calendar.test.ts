import { describe, expect, it } from 'vitest';
import {
  calendarOrdinal,
  getCalendarDate,
  getCountdownDays,
  parseCalendarDate,
} from '../src/widgets/countdown/calendar';

describe('countdown calendar dates', () => {
  it('handles the complete four-digit year range without the Date.UTC 1900 offset', () => {
    expect(calendarOrdinal('0001-01-01')).toBe(1);
    expect(calendarOrdinal('9999-12-31')).toBe(3_652_059);
    expect(calendarOrdinal('0100-01-01') - calendarOrdinal('0099-12-31')).toBe(1);
    expect(getCalendarDate(new Date('0099-12-31T12:00:00Z'), 'UTC')).toBe('0099-12-31');
  });

  it('applies the Gregorian century rule rather than accepting every fourth year', () => {
    expect(calendarOrdinal('1900-03-01') - calendarOrdinal('1900-02-28')).toBe(1);
    expect(calendarOrdinal('2000-03-01') - calendarOrdinal('2000-02-28')).toBe(2);
    expect(() => parseCalendarDate('1900-02-29')).toThrow();
    expect(parseCalendarDate('2000-02-29')).toEqual({ year: 2000, month: 2, day: 29 });
  });

  it.each([
    '',
    '2026-2-03',
    '2026-02-3',
    '2026-02-29',
    '2024-04-31',
    '2026-00-01',
    '2026-13-01',
    '2026-01-00',
    '2026-01-32',
    '0000-01-01',
    '10000-01-01',
    ' 2026-01-01',
    '2026-01-01 ',
    '2026-01-01T00:00:00Z',
    '２０２６-01-01',
  ])('rejects malformed and nonexistent dates instead of rolling them forward: %s', (value) => {
    expect(() => parseCalendarDate(value)).toThrow();
  });

  it('gives independent calendar days for zones on opposite sides of the date line', () => {
    const instant = new Date('2026-01-01T10:30:00Z');
    expect(getCalendarDate(instant, 'Pacific/Kiritimati')).toBe('2026-01-02');
    expect(getCalendarDate(instant, 'Pacific/Pago_Pago')).toBe('2025-12-31');
    expect(getCountdownDays('2026-01-02', 'Pacific/Kiritimati', instant)).toBe(0);
    expect(getCountdownDays('2026-01-02', 'Pacific/Pago_Pago', instant)).toBe(2);
  });

  it('changes at midnight in a quarter-hour time zone', () => {
    expect(getCountdownDays('2026-01-02', 'Asia/Kathmandu', new Date('2026-01-01T18:14:59Z'))).toBe(
      1,
    );
    expect(getCountdownDays('2026-01-02', 'Asia/Kathmandu', new Date('2026-01-01T18:15:00Z'))).toBe(
      0,
    );
  });

  it.each([
    ['2026-03-09', '2026-03-08T05:00:00Z', 1],
    ['2026-03-09', '2026-03-09T03:59:59Z', 1],
    ['2026-03-09', '2026-03-09T04:00:00Z', 0],
    ['2026-11-02', '2026-11-01T04:00:00Z', 1],
    ['2026-11-02', '2026-11-01T05:30:00Z', 1],
    ['2026-11-02', '2026-11-01T06:30:00Z', 1],
    ['2026-11-02', '2026-11-02T04:59:59Z', 1],
    ['2026-11-02', '2026-11-02T05:00:00Z', 0],
    ['2026-11-02', '2026-11-03T05:00:00Z', -1],
  ] as const)(
    'counts calendar days on 23-hour and 25-hour days: %s at %s',
    (target, timestamp, days) => {
      expect(getCountdownDays(target, 'America/New_York', new Date(timestamp))).toBe(days);
    },
  );

  it('uses the device calendar for local and refuses invalid instants', () => {
    const instant = new Date(2026, 3, 7, 23, 59);
    expect(getCalendarDate(instant, 'local')).toBe('2026-04-07');
    expect(getCountdownDays('2026-04-06', 'local', instant)).toBe(-1);
    expect(() => getCalendarDate(new Date(NaN), 'UTC')).toThrow();
  });
});

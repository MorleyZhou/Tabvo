import { afterEach, describe, expect, it, vi } from 'vitest';
import { createCountdownConfig, parseCountdownConfig } from '../src/widgets/countdown/config';

afterEach(() => vi.useRealTimers());

describe('countdown instance configuration', () => {
  it.each([
    [new Date(2026, 11, 31, 23, 59), '2027-01-01'],
    [new Date(2028, 1, 28, 23, 59), '2028-02-29'],
    [new Date(2026, 1, 28, 23, 59), '2026-03-01'],
  ])('defaults each new instance to the next local calendar day at %s', (instant, expected) => {
    vi.useFakeTimers();
    vi.setSystemTime(instant);
    const first = createCountdownConfig();
    const second = createCountdownConfig();
    first.title = 'Changed';
    expect(second).toEqual({ title: '', targetDate: expected, timeZone: 'local' });
    expect(first).not.toBe(second);
  });

  it('returns a separate canonical config without modifying its input', () => {
    const input = Object.freeze({
      title: '  旅行  ',
      targetDate: '2028-02-29',
      timeZone: ' US/Eastern ',
    });
    const parsed = parseCountdownConfig(input);
    expect(parsed).toEqual({
      title: '旅行',
      targetDate: '2028-02-29',
      timeZone: 'America/New_York',
    });
    parsed.title = 'Different instance';
    expect(input.title).toBe('  旅行  ');
    expect(input.timeZone).toBe(' US/Eastern ');
  });

  it('preserves the full date range and supports local and UTC without fixed offsets', () => {
    expect(
      parseCountdownConfig({ title: '', targetDate: '0001-01-01', timeZone: 'local' }).targetDate,
    ).toBe('0001-01-01');
    expect(
      parseCountdownConfig({ title: 'End', targetDate: '9999-12-31', timeZone: 'UTC' }).timeZone,
    ).toBe('UTC');
  });

  it.each([
    null,
    [],
    {},
    { title: '', targetDate: '2026-02-29', timeZone: 'UTC' },
    { title: '', targetDate: new Date(), timeZone: 'UTC' },
    { title: 42, targetDate: '2026-12-01', timeZone: 'UTC' },
    { title: 'a'.repeat(81), targetDate: '2026-12-01', timeZone: 'UTC' },
    { title: 'Title\nInjected line', targetDate: '2026-12-01', timeZone: 'UTC' },
    { title: '', targetDate: '2026-12-01', timeZone: '+08:00' },
    { title: '', targetDate: '2026-12-01', timeZone: 'Invalid/Nowhere' },
    { title: '', targetDate: '2026-12-01', timeZone: '' },
    { title: '', targetDate: '2026-12-01', timeZone: 'UTC', reminders: true },
  ])('rejects invalid values and undeclared config fields: %j', (value) => {
    expect(() => parseCountdownConfig(value)).toThrow();
  });
});

import { describe, expect, it } from 'vitest';
import { createClockConfig, parseClockConfig } from '../src/widgets/clock/config';
import { getClockDisplay } from '../src/widgets/clock/format';
import { createSearchConfig, parseSearchConfig } from '../src/widgets/search/config';

describe('clock instance configuration', () => {
  it('creates independent defaults and canonicalizes validated labels and time zones', () => {
    const first = createClockConfig(),
      second = createClockConfig();
    first.label = 'Shanghai';
    first.timeZone = 'Asia/Shanghai';
    expect(second).toEqual({ timeZone: 'local', hourCycle: 'h23', label: '' });
    const input = { timeZone: ' Asia/Shanghai ', hourCycle: 'h12', label: '  上海  ' };
    const parsed = parseClockConfig(input);
    expect(parsed).toEqual({ timeZone: 'Asia/Shanghai', hourCycle: 'h12', label: '上海' });
    parsed.label = 'Changed';
    expect(input.label).toBe('  上海  ');
  });

  it.each([
    null,
    [],
    {},
    { timeZone: '+08:00', hourCycle: 'h23', label: '' },
    { timeZone: 'Invalid/Nowhere', hourCycle: 'h23', label: '' },
    { timeZone: 'local', hourCycle: 'h24', label: '' },
    { timeZone: 'UTC', hourCycle: 'h12', label: 'a'.repeat(81) },
    { timeZone: 'UTC', hourCycle: 'h23', label: '', offsetHours: 8 },
  ])('rejects invalid or undeclared clock settings: %j', (value) => {
    expect(() => parseClockConfig(value)).toThrow();
  });

  it('uses seasonal IANA offsets rather than adding a fixed number of hours', () => {
    const config = parseClockConfig({
      timeZone: 'America/New_York',
      hourCycle: 'h23',
      label: 'New York',
    });
    expect(getClockDisplay(new Date('2026-01-01T12:00:00Z'), config, 'en').time).toBe('07:00');
    expect(getClockDisplay(new Date('2026-07-01T12:00:00Z'), config, 'en').time).toBe('08:00');
  });

  it('uses the configured hour cycle at midnight/noon and the same zone for the date', () => {
    const config = parseClockConfig({ timeZone: 'Asia/Tokyo', hourCycle: 'h23', label: '' });
    const midnight = new Date('2026-01-01T15:00:00Z');
    expect(getClockDisplay(midnight, config, 'en')).toMatchObject({
      time: '00:00',
      dayPeriod: '',
      date: 'January 2',
    });
    expect(getClockDisplay(midnight, { ...config, hourCycle: 'h12' }, 'en')).toMatchObject({
      time: '12:00',
      dayPeriod: 'AM',
    });
    expect(
      getClockDisplay(
        new Date('2026-01-02T03:04:05Z'),
        { ...config, hourCycle: 'h12' },
        'en',
        true,
      ),
    ).toMatchObject({ time: '12:04:05', dayPeriod: 'PM' });
  });

  it('keeps the configured zone identifiable even when the custom label names another city', () => {
    const display = getClockDisplay(
      new Date('2026-01-01T00:00:00Z'),
      { timeZone: 'Asia/Tokyo', hourCycle: 'h23', label: '纽约' },
      'zh-CN',
    );
    expect(display).toMatchObject({ zoneId: 'Asia/Tokyo', zoneLabel: '东京', zoneName: 'UTC+9' });
  });

  it('moves time, date and weekday across the date boundary independently for each zone', () => {
    const instant = new Date('2026-01-01T02:00:00Z');
    const config = { ...createClockConfig(), timeZone: 'Asia/Tokyo' };
    expect(getClockDisplay(instant, config, 'en')).toMatchObject({
      time: '11:00',
      date: 'January 1',
      weekday: 'Thursday',
      zoneName: 'UTC+9',
    });
    expect(
      getClockDisplay(instant, { ...config, timeZone: 'America/Los_Angeles' }, 'en'),
    ).toMatchObject({
      time: '18:00',
      date: 'December 31',
      weekday: 'Wednesday',
      zoneName: 'UTC-8',
    });
  });

  it('uses the actual offset on both sides of DST gaps and repeated wall-clock times', () => {
    const config = { ...createClockConfig(), timeZone: 'America/New_York' };
    expect(getClockDisplay(new Date('2026-03-08T06:59:00Z'), config, 'en')).toMatchObject({
      time: '01:59',
      zoneName: 'UTC-5',
    });
    expect(getClockDisplay(new Date('2026-03-08T07:00:00Z'), config, 'en')).toMatchObject({
      time: '03:00',
      zoneName: 'UTC-4',
    });
    expect(getClockDisplay(new Date('2026-11-01T05:30:00Z'), config, 'en')).toMatchObject({
      time: '01:30',
      zoneName: 'UTC-4',
    });
    expect(getClockDisplay(new Date('2026-11-01T06:30:00Z'), config, 'en')).toMatchObject({
      time: '01:30',
      zoneName: 'UTC-5',
    });
  });

  it('preserves fractional UTC offsets instead of rounding to whole hours', () => {
    expect(
      getClockDisplay(
        new Date('2026-01-01T00:00:00Z'),
        { ...createClockConfig(), timeZone: 'Asia/Kathmandu' },
        'en',
      ),
    ).toMatchObject({ time: '05:45', zoneName: 'UTC+5:45' });
  });
});

describe('search instance configuration', () => {
  it('creates an isolated browser-default config for every instance', () => {
    const first = createSearchConfig(),
      second = createSearchConfig();
    first.engine = 'bing';
    expect(second).toEqual({ engine: 'default' });
  });

  it.each(['default', 'duckduckgo', 'google', 'bing'])(
    'accepts the packaged %s provider',
    (engine) => {
      expect(parseSearchConfig({ engine })).toEqual({ engine });
    },
  );

  it.each([
    null,
    [],
    {},
    { engine: 'https://evil.example/' },
    { engine: '__proto__' },
    { engine: 'google', url: 'https://evil.example/' },
  ])('rejects arbitrary provider/config input: %j', (value) => {
    expect(() => parseSearchConfig(value)).toThrow();
  });
});

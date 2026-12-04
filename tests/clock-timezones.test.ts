import { describe, expect, it } from 'vitest';
import {
  filterClockTimeZones,
  getClockTimeZoneLabel,
  getClockTimeZoneOptions,
  resolveClockTimeZone,
} from '../src/widgets/clock/timezones';

const available = ['Asia/Shanghai', 'Asia/Tokyo', 'America/New_York', 'Pacific/Chatham'];

describe('clock time-zone selection', () => {
  it('always offers device time, UTC and an existing valid zone omitted by runtime enumeration', () => {
    const options = getClockTimeZoneOptions('zh-CN', 'America/Argentina/Salta', available);
    const ids = options.map((option) => option.value);
    expect(ids).toEqual(expect.arrayContaining(['local', 'UTC', 'America/Argentina/Salta']));
    expect(new Set(ids).size).toBe(ids.length);
    expect(options[0]!.label).toContain(resolveClockTimeZone('local'));
  });

  it.each([
    ['北京', 'Asia/Shanghai'],
    ['中国', 'Asia/Shanghai'],
    ['东京', 'Asia/Tokyo'],
    ['new york', 'America/New_York'],
    ['AMERICA/NEW_YORK', 'America/New_York'],
    ['asia tokyo', 'Asia/Tokyo'],
  ])('finds %s by localized city, English city or IANA identifier', (query, expected) => {
    const options = getClockTimeZoneOptions('en', 'local', available);
    expect(filterClockTimeZones(options, query).map((option) => option.value)).toContain(expected);
  });

  it('leaves input options unchanged and reports an empty match instead of changing the selection', () => {
    const options = getClockTimeZoneOptions('zh-CN', 'Asia/Tokyo', available);
    const before = structuredClone(options);
    expect(filterClockTimeZones(options, '没有这个城市')).toEqual([]);
    expect(filterClockTimeZones(options, '  ')).toEqual(options);
    expect(options).toEqual(before);
    expect(options.find((option) => option.value === 'Asia/Tokyo')).toBeDefined();
  });

  it('formats unknown city names from IANA and resolves the actual local zone', () => {
    expect(getClockTimeZoneLabel('Pacific/Chatham', 'zh-CN')).toBe('Chatham');
    expect(getClockTimeZoneLabel('America/Los_Angeles', 'en')).toBe('Los Angeles');
    expect(resolveClockTimeZone('local')).toBe(
      new Intl.DateTimeFormat().resolvedOptions().timeZone,
    );
    expect(getClockTimeZoneLabel('local', 'zh-CN')).toContain('本地');
  });
});

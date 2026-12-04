import type { ClockConfig } from './config';
import { getClockTimeZoneLabel, resolveClockTimeZone } from './timezones';

/** All display fields come from one instant and Intl's IANA/DST rules. */
export function getClockDisplay(
  instant: Date,
  config: Readonly<ClockConfig>,
  language: 'zh-CN' | 'en',
  detailed = false,
) {
  const locale = language === 'en' ? 'en-US' : 'zh-CN';
  const zoneId = resolveClockTimeZone(config.timeZone);
  const zone: Intl.DateTimeFormatOptions = { timeZone: zoneId };
  const parts = new Intl.DateTimeFormat(locale, {
    ...zone,
    hour: '2-digit',
    minute: '2-digit',
    ...(detailed ? { second: '2-digit' as const } : {}),
    hourCycle: config.hourCycle,
  }).formatToParts(instant);
  return {
    hour: parts.find((part) => part.type === 'hour')?.value ?? '',
    minute: parts.find((part) => part.type === 'minute')?.value ?? '',
    time: parts
      .filter((part) => part.type !== 'dayPeriod')
      .map((part) => part.value)
      .join('')
      .trim(),
    dayPeriod: parts.find((part) => part.type === 'dayPeriod')?.value ?? '',
    date: new Intl.DateTimeFormat(locale, { ...zone, month: 'long', day: 'numeric' }).format(
      instant,
    ),
    weekday: new Intl.DateTimeFormat(locale, { ...zone, weekday: 'long' }).format(instant),
    zoneName:
      new Intl.DateTimeFormat('en-US', { ...zone, timeZoneName: 'shortOffset' })
        .formatToParts(instant)
        .find((part) => part.type === 'timeZoneName')
        ?.value.replace('GMT', 'UTC') ?? '',
    zoneId,
    zoneLabel: getClockTimeZoneLabel(config.timeZone, language),
  };
}

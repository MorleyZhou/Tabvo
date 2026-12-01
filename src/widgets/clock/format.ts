import type { ClockConfig } from './config';

/** All display fields come from one instant and Intl's IANA/DST rules. */
export function getClockDisplay(
  instant: Date,
  config: Readonly<ClockConfig>,
  language: 'zh-CN' | 'en',
  detailed = false,
) {
  const locale = language === 'en' ? 'en-US' : 'zh-CN';
  const zone: Intl.DateTimeFormatOptions =
    config.timeZone === 'local' ? {} : { timeZone: config.timeZone };
  const parts = new Intl.DateTimeFormat(locale, {
    ...zone,
    hour: '2-digit',
    minute: '2-digit',
    ...(detailed ? { second: '2-digit' as const } : {}),
    hourCycle: config.hourCycle,
  }).formatToParts(instant);
  return {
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
      new Intl.DateTimeFormat(locale, { ...zone, timeZoneName: 'short' })
        .formatToParts(instant)
        .find((part) => part.type === 'timeZoneName')?.value ?? '',
    zoneLabel:
      config.timeZone === 'local'
        ? language === 'en'
          ? 'Local time'
          : '本地时间'
        : config.timeZone,
  };
}

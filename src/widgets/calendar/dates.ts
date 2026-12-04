export type CalendarLanguage = 'zh-CN' | 'en';
const dayMs = 86_400_000;
const formatters = new Map<string, Intl.DateTimeFormat>();
const resolvedZones = new Map<string, string>();

export function resolveTimeZone(zone: string): string {
  if (zone === 'local') return new Intl.DateTimeFormat().resolvedOptions().timeZone;
  let resolved = resolvedZones.get(zone);
  if (!resolved) {
    resolved = new Intl.DateTimeFormat('en', { timeZone: zone }).resolvedOptions().timeZone;
    resolvedZones.set(zone, resolved);
  }
  return resolved;
}
export function parseTimeZone(value: unknown): string {
  if (value === 'local') return value;
  if (typeof value !== 'string' || value.length > 100 || !/^[A-Za-z][A-Za-z0-9_+/-]*$/.test(value))
    throw new Error('请选择有效的 IANA 时区。');
  try {
    return resolveTimeZone(value);
  } catch {
    throw new Error('请选择有效的 IANA 时区。');
  }
}
function utcDate(year: number, month: number, day: number, hour = 0, minute = 0, second = 0): Date {
  const date = new Date(0);
  date.setUTCFullYear(year, month - 1, day);
  date.setUTCHours(hour, minute, second, 0);
  return date;
}
export function isCalendarDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value) || value.startsWith('0000')) return false;
  const [year, month, day] = value.split('-').map(Number);
  const date = utcDate(year!, month!, day!);
  return (
    date.getUTCFullYear() === year && date.getUTCMonth() + 1 === month && date.getUTCDate() === day
  );
}
export function addDateDays(value: string, amount: number): string {
  if (!isCalendarDate(value) || !Number.isInteger(amount)) throw new Error('日期无效。');
  const date = new Date(`${value}T12:00:00Z`);
  date.setUTCDate(date.getUTCDate() + amount);
  const result = date.toISOString().slice(0, 10);
  if (!isCalendarDate(result)) throw new Error('日期超出可用范围。');
  return result;
}
function partsAt(instant: Date, zone: string) {
  const resolved = resolveTimeZone(zone);
  let formatter = formatters.get(resolved);
  if (!formatter) {
    formatter = new Intl.DateTimeFormat('en-CA', {
      timeZone: resolved,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      era: 'short',
      hourCycle: 'h23',
    });
    formatters.set(resolved, formatter);
  }
  const values: Record<string, number> = {};
  let beforeCommonEra = false;
  for (const part of formatter.formatToParts(instant))
    if (part.type === 'era') beforeCommonEra = part.value === 'BC' || part.value === 'BCE';
    else if (part.type !== 'literal') values[part.type] = Number(part.value);
  if (beforeCommonEra) values.year = 1 - values.year!;
  return values as Record<'year' | 'month' | 'day' | 'hour' | 'minute' | 'second', number>;
}
const pad = (value: number, digits = 2) => String(value).padStart(digits, '0');
export function calendarDate(instant: Date, zone: string): string {
  const p = partsAt(instant, zone);
  return `${pad(p.year, 4)}-${pad(p.month)}-${pad(p.day)}`;
}
export function wallTimeAt(instant: Date, zone: string): string {
  const p = partsAt(instant, zone);
  return `${pad(p.year, 4)}-${pad(p.month)}-${pad(p.day)}T${pad(p.hour)}:${pad(p.minute)}`;
}
/** Candidate offsets are verified against the complete wall clock; never attach a zone to browser-local input. */
export function wallTimeCandidates(value: string, zone: string): string[] {
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(value) || !isCalendarDate(value.slice(0, 10)))
    throw new Error('请输入有效的日期和时间。');
  const [hour, minute] = value.slice(11).split(':').map(Number);
  if (hour! > 23 || minute! > 59) throw new Error('请输入有效的日期和时间。');
  const [year, month, day] = value.slice(0, 10).split('-').map(Number);
  const target = utcDate(year!, month!, day!, hour, minute).getTime();
  const resolved = resolveTimeZone(zone);
  const offsets = new Set<number>();
  for (let hours = -48; hours <= 48; hours += 3) {
    const probe = target + hours * 3_600_000;
    const probeYear = new Date(probe).getUTCFullYear();
    if (probeYear < 1 || probeYear > 9999) continue;
    const p = partsAt(new Date(probe), resolved);
    offsets.add(utcDate(p.year, p.month, p.day, p.hour, p.minute, p.second).getTime() - probe);
  }
  return [
    ...new Set(
      [...offsets]
        .map((offset) => new Date(target - offset))
        .filter(
          (candidate) => candidate.getUTCFullYear() >= 1 && candidate.getUTCFullYear() <= 9999,
        )
        .map((candidate) => candidate.toISOString())
        .filter((instant) => wallTimeAt(new Date(instant), resolved) === value),
    ),
  ].sort();
}
export function wallTimeToUTC(
  value: string,
  zone: string,
  choice: 'reject' | 'earlier' | 'later' = 'reject',
): string {
  const candidates = wallTimeCandidates(value, zone);
  if (!candidates.length) throw new Error('此时刻因时区或夏令时调整而不存在，请选择其他时间。');
  if (candidates.length > 1 && choice === 'reject')
    throw new Error('此时刻重复出现，请选择较早或较晚的时刻。');
  return choice === 'later' ? candidates.at(-1)! : candidates[0]!;
}
export function instantChoice(instant: string, zone: string): 'reject' | 'earlier' | 'later' {
  const candidates = wallTimeCandidates(wallTimeAt(new Date(instant), zone), zone);
  if (candidates.length < 2) return 'reject';
  return candidates.length > 1 &&
    new Date(instant).getTime() >= new Date(candidates.at(-1)!).getTime()
    ? 'later'
    : 'earlier';
}
export function shiftMonth(month: string, amount: number): string {
  if (!isCalendarDate(`${month}-01`)) throw new Error('月份无效。');
  const date = new Date(`${month}-01T12:00:00Z`);
  date.setUTCMonth(date.getUTCMonth() + amount);
  const value = date.toISOString().slice(0, 7);
  if (!isCalendarDate(`${value}-01`)) throw new Error('月份超出可用范围。');
  return value;
}
export function monthDays(month: string): Array<{ date: string | null; current: boolean }> {
  if (!isCalendarDate(`${month}-01`)) throw new Error('月份无效。');
  const first = new Date(`${month}-01T12:00:00Z`);
  const start = first.getTime() - ((first.getUTCDay() + 6) % 7) * dayMs;
  return Array.from({ length: 42 }, (_, index) => {
    const value = new Date(start + index * dayMs).toISOString().slice(0, 10);
    return { date: isCalendarDate(value) ? value : null, current: value.startsWith(month) };
  });
}
export interface EventRange {
  readonly allDay: boolean;
  readonly start: string;
  readonly end: string;
}
export function eventOnDay(event: EventRange, day: string, zone: string): boolean {
  if (event.allDay) return event.start <= day && day < event.end;
  return (
    calendarDate(new Date(event.start), zone) <= day &&
    day <= calendarDate(new Date(new Date(event.end).getTime() - 1), zone)
  );
}
export function eventRangeLabel(
  event: EventRange,
  zone: string,
  language: CalendarLanguage,
): string {
  const locale = language === 'en' ? 'en-US' : 'zh-CN';
  if (event.allDay) {
    const last = addDateDays(event.end, -1);
    return `${event.start}${last === event.start ? '' : ` – ${last}`} · ${language === 'en' ? 'All day' : '全天'}`;
  }
  const format = new Intl.DateTimeFormat(locale, {
    timeZone: resolveTimeZone(zone),
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  });
  return `${format.format(new Date(event.start))} – ${format.format(new Date(event.end))}`;
}

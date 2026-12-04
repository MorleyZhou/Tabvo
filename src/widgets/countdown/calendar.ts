interface CalendarDate {
  year: number;
  month: number;
  day: number;
}

function leapYear(year: number): boolean {
  return year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
}

function monthLength(year: number, month: number): number {
  return [31, leapYear(year) ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][month - 1] ?? 0;
}

/** Parse calendar dates without Date's rollover or special handling of years 0–99. */
export function parseCalendarDate(value: string): CalendarDate {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) throw new Error('Invalid calendar date.');
  const [year, month, day] = value.split('-').map(Number) as [number, number, number];
  if (
    year < 1 ||
    year > 9999 ||
    month < 1 ||
    month > 12 ||
    day < 1 ||
    day > monthLength(year, month)
  )
    throw new Error('Invalid calendar date.');
  return { year, month, day };
}

function formatDate({ year, month, day }: CalendarDate): string {
  return `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

/** An ordinal counts Gregorian calendar days, independent of time zone offsets and DST. */
export function calendarOrdinal(value: string): number {
  const { year, month, day } = parseCalendarDate(value);
  const previousYear = year - 1;
  let ordinal =
    previousYear * 365 +
    Math.floor(previousYear / 4) -
    Math.floor(previousYear / 100) +
    Math.floor(previousYear / 400) +
    day;
  for (let preceding = 1; preceding < month; preceding++) ordinal += monthLength(year, preceding);
  return ordinal;
}

export function getCalendarDate(instant: Date, timeZone: string): string {
  const parts = new Intl.DateTimeFormat('en-US', {
    calendar: 'gregory',
    numberingSystem: 'latn',
    timeZone: timeZone === 'local' ? undefined : timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    era: 'short',
  }).formatToParts(instant);
  const part = (name: Intl.DateTimeFormatPartTypes) =>
    parts.find((value) => value.type === name)?.value;
  if (part('era') !== 'AD') throw new Error('Calendar date is out of range.');
  const result = formatDate({
    year: Number(part('year')),
    month: Number(part('month')),
    day: Number(part('day')),
  });
  parseCalendarDate(result);
  return result;
}

export function getTomorrowDate(instant = new Date()): string {
  const today = parseCalendarDate(getCalendarDate(instant, 'local'));
  today.day += 1;
  if (today.day > monthLength(today.year, today.month)) {
    today.day = 1;
    today.month += 1;
    if (today.month > 12) {
      today.month = 1;
      today.year += 1;
    }
  }
  const result = formatDate(today);
  parseCalendarDate(result);
  return result;
}

export function getCountdownDays(
  targetDate: string,
  timeZone: string,
  instant = new Date(),
): number {
  return calendarOrdinal(targetDate) - calendarOrdinal(getCalendarDate(instant, timeZone));
}

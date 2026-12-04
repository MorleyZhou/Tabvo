import type { NewCalendarEvent } from './types';

export const CALENDAR_LIMITS = Object.freeze({
  calendars: 128,
  events: 10_000,
  bytes: 8 * 1024 * 1024,
});
const fields = ['title', 'description', 'allDay', 'start', 'end', 'timeZone'];

export function calendarTitle(value: unknown, max = 500): string {
  if (
    typeof value !== 'string' ||
    !value.trim() ||
    value.trim().length > max ||
    /[\r\n]/.test(value)
  )
    throw new Error(`请输入 1–${max} 个字符的标题。`);
  return value.trim();
}

export function calendarDate(value: unknown): string {
  if (typeof value !== 'string' || !/^(?!0000)\d{4}-\d{2}-\d{2}$/.test(value))
    throw new Error('请选择有效的日历日期。');
  const date = new Date(`${value}T00:00:00.000Z`);
  if (!Number.isFinite(date.getTime()) || date.toISOString().slice(0, 10) !== value)
    throw new Error('请选择有效的日历日期。');
  return value;
}

export function calendarTimeZone(value: unknown): string {
  if (value === 'local') return value;
  if (
    typeof value !== 'string' ||
    value.length > 100 ||
    !/^[A-Za-z][A-Za-z0-9_+-]*(?:\/[A-Za-z0-9_+-]+)*$/.test(value)
  )
    throw new Error('请选择有效的时区。');
  try {
    return new Intl.DateTimeFormat('en-US', { timeZone: value }).resolvedOptions().timeZone;
  } catch {
    throw new Error('请选择有效的时区。');
  }
}

function calendarInstant(value: unknown): string {
  if (typeof value !== 'string') throw new Error('定时日程需要有效的 UTC 时间。');
  const parts = /^(\d{4}-\d{2}-\d{2})T(\d{2}):(\d{2})(?::(\d{2})(?:\.\d{1,3})?)?Z$/.exec(value);
  if (!parts || Number(parts[2]) > 23 || Number(parts[3]) > 59 || Number(parts[4] ?? 0) > 59)
    throw new Error('定时日程需要有效的 UTC 时间。');
  calendarDate(parts[1]);
  const instant = new Date(value);
  if (!Number.isFinite(instant.getTime())) throw new Error('定时日程需要有效的 UTC 时间。');
  return instant.toISOString();
}

export function assertCalendarEventPatch(value: unknown): asserts value is Record<string, unknown> {
  if (
    !value ||
    typeof value !== 'object' ||
    Array.isArray(value) ||
    Object.keys(value).some((key) => !fields.includes(key))
  )
    throw new Error('日程包含不支持的字段。');
}

export function parseCalendarEventInput(value: unknown): Required<NewCalendarEvent> {
  assertCalendarEventPatch(value);
  const title = calendarTitle(value.title);
  const description = Object.hasOwn(value, 'description') ? value.description : '';
  if (typeof description !== 'string' || description.length > 10_000)
    throw new Error('日程备注最多 10000 个字符。');
  if (typeof value.allDay !== 'boolean') throw new Error('请选择日程类型。');
  const timeZone = calendarTimeZone(value.timeZone);
  const start = value.allDay ? calendarDate(value.start) : calendarInstant(value.start);
  const end = value.allDay ? calendarDate(value.end) : calendarInstant(value.end);
  if (end <= start) throw new Error('结束时间必须晚于开始时间，全天日程的结束日期不包含在内。');
  return { title, description, allDay: value.allDay, start, end, timeZone };
}

import {
  addDateDays,
  calendarDate,
  eventOnDay,
  isCalendarDate,
  shiftMonth,
  wallTimeAt,
  type EventRange,
} from './dates';
export const CALENDAR_VIEWS = ['day', 'week', 'month', 'agenda'] as const;
export type CalendarView = (typeof CALENDAR_VIEWS)[number];
export type CalendarDestination =
  | { kind: 'browse'; date: string; view?: CalendarView; calendarId?: string }
  | { kind: 'draft'; date: string; time?: string; view?: CalendarView; calendarId?: string }
  | { kind: 'event'; id: string };
export function readCalendarDestination(
  itemId: string | undefined,
): CalendarDestination | undefined {
  if (!itemId) return;
  const browse = /^browse-(day|week|month|agenda)-(\d{4}-\d{2}-\d{2})(?:-([A-Za-z0-9_-]+))?$/.exec(
    itemId,
  );
  if (browse && isCalendarDate(browse[2]!))
    return {
      kind: 'browse',
      view: browse[1] as CalendarView,
      date: browse[2]!,
      ...(browse[3] ? { calendarId: browse[3] } : {}),
    };
  const legacy = /^day-(\d{4}-\d{2}-\d{2})$/.exec(itemId);
  if (legacy && isCalendarDate(legacy[1]!))
    return { kind: 'browse', view: 'day', date: legacy[1]! };
  const draft =
    /^draft-(?:(day|week|month|agenda)-)?(\d{4}-\d{2}-\d{2})-(all|\d{4})(?:-([A-Za-z0-9_-]+))?$/.exec(
      itemId,
    );
  if (
    draft &&
    isCalendarDate(draft[2]!) &&
    (draft[3] === 'all' || (Number(draft[3]!.slice(0, 2)) < 24 && Number(draft[3]!.slice(2)) < 60))
  )
    return {
      kind: 'draft',
      date: draft[2]!,
      ...(draft[1] ? { view: draft[1] as CalendarView } : {}),
      ...(draft[3] === 'all' ? {} : { time: `${draft[3]!.slice(0, 2)}:${draft[3]!.slice(2)}` }),
      ...(draft[4] ? { calendarId: draft[4] } : {}),
    };
  return { kind: 'event', id: itemId };
}
export function browseItemId(
  view: CalendarView,
  date: string,
  calendarId: string | null = null,
): string {
  if (!isCalendarDate(date)) throw new Error('日期无效。');
  const value = `browse-${view}-${date}${calendarId ? `-${calendarId}` : ''}`;
  if (value.length > 100 || !/^[A-Za-z0-9_-]+$/.test(value)) throw new Error('日历导航范围无效。');
  return value;
}
export function draftItemId(
  date: string,
  time?: string,
  calendarId: string | null = null,
  view?: CalendarView,
): string {
  if (!isCalendarDate(date) || (time !== undefined && !/^([01]\d|2[0-3]):[0-5]\d$/.test(time)))
    throw new Error('日期或时间无效。');
  const value = `draft-${view ? `${view}-` : ''}${date}-${time?.replace(':', '') ?? 'all'}${calendarId ? `-${calendarId}` : ''}`;
  if (value.length > 100 || !/^[A-Za-z0-9_-]+$/.test(value)) throw new Error('日历导航范围无效。');
  return value;
}
export interface CalendarBrowseContext {
  session: string;
  date: string;
  view: CalendarView;
  calendarId: string | null;
}
export function resolveBrowseContext(
  previous: CalendarBrowseContext | undefined,
  session: string,
  destination: CalendarDestination | undefined,
  config: { calendarId: string | null; view: CalendarView },
  today: string,
  eventDate?: string,
): CalendarBrowseContext {
  if (destination?.kind === 'browse')
    return {
      session,
      date: destination.date,
      view: destination.view ?? config.view,
      calendarId: config.calendarId ?? destination.calendarId ?? null,
    };
  if (destination?.kind === 'draft')
    return {
      session,
      date: destination.date,
      view: destination.view ?? config.view,
      calendarId: config.calendarId ?? destination.calendarId ?? null,
    };
  if (previous?.session === session) return previous;
  return { session, date: eventDate ?? today, view: config.view, calendarId: config.calendarId };
}
export function weekStart(date: string): string {
  if (!isCalendarDate(date)) throw new Error('日期无效。');
  return addDateDays(date, -((new Date(`${date}T12:00:00Z`).getUTCDay() + 6) % 7));
}
export function rangeDates(date: string, view: CalendarView): string[] {
  const start = view === 'week' ? weekStart(date) : date;
  return Array.from({ length: view === 'week' || view === 'agenda' ? 7 : 1 }, (_, index) => {
    try {
      return addDateDays(start, index);
    } catch {
      return null;
    }
  }).filter((value): value is string => value !== null);
}
export function moveViewDate(date: string, view: CalendarView, direction: -1 | 1): string {
  if (view !== 'month') return addDateDays(date, direction * (view === 'day' ? 1 : 7));
  const month = shiftMonth(date.slice(0, 7), direction);
  const [year, number] = month.split('-').map(Number);
  const last = new Date(0);
  last.setUTCFullYear(year!, number!, 0);
  last.setUTCHours(12, 0, 0, 0);
  return `${month}-${String(Math.min(Number(date.slice(8)), last.getUTCDate())).padStart(2, '0')}`;
}
export function defaultDraftRange(date: string, now: Date, zone: string, time?: string) {
  if (!isCalendarDate(date)) throw new Error('日期无效。');
  const clock = wallTimeAt(now, zone).slice(11);
  const minute = Number(clock.slice(0, 2)) * 60 + Number(clock.slice(3));
  const next = Math.min(1439, Math.ceil(minute / 30) * 30);
  const startTime = `${date}T${time ?? `${String(Math.floor(next / 60)).padStart(2, '0')}:${String(next % 60).padStart(2, '0')}`}`;
  const end = new Date(`${startTime}:00Z`);
  end.setUTCMinutes(end.getUTCMinutes() + 60);
  return {
    allDay: time === undefined,
    startDate: date,
    endDate: date,
    startTime,
    endTime: end.toISOString().slice(0, 16),
  };
}
export function eventsOnDate<Event extends EventRange>(
  events: readonly Event[],
  date: string,
  zone: string,
): Event[] {
  return events.filter((event) => eventOnDay(event, date, zone));
}
export function groupOverlappingEvents<Event extends EventRange & { readonly id: string }>(
  events: readonly Event[],
): Array<{ events: Event[]; concurrent: number }> {
  const groups: Array<{ events: Event[]; concurrent: number }> = [];
  let end = -Infinity;
  for (const event of events
    .filter((value) => !value.allDay)
    .sort(
      (a, b) =>
        Date.parse(a.start) - Date.parse(b.start) ||
        Date.parse(a.end) - Date.parse(b.end) ||
        a.id.localeCompare(b.id),
    )) {
    const start = Date.parse(event.start);
    if (!groups.length || start >= end) {
      groups.push({ events: [], concurrent: 1 });
      end = -Infinity;
    }
    groups.at(-1)!.events.push(event);
    end = Math.max(end, Date.parse(event.end));
  }
  for (const group of groups) {
    let count = 0;
    const points = group.events
      .flatMap((event) => [
        { time: Date.parse(event.start), change: 1 },
        { time: Date.parse(event.end), change: -1 },
      ])
      .sort((a, b) => a.time - b.time || a.change - b.change);
    for (const point of points) {
      count += point.change;
      group.concurrent = Math.max(group.concurrent, count);
    }
  }
  return groups;
}
export function eventStartDate(event: EventRange, zone: string): string {
  return event.allDay ? event.start : calendarDate(new Date(event.start), zone);
}

import type { WidgetInstance, WidgetSize } from '../../widget-system/contract';
import { calendarDate, parseTimeZone } from './dates';
import { CALENDAR_VIEWS, type CalendarView } from './views';
export const CALENDAR_TYPE = 'calendar';
export const CALENDAR_VIEW_ID = 'calendar';
export const CALENDAR_PROJECTION_ID = 'calendar.events';
export const calendarTitle = { 'zh-CN': '日程月历', en: 'Calendar' } as const;
export const calendarSizes = [
  { id: 'compact', columns: 1, rows: 1 },
  { id: '1x1', columns: 2, rows: 2 },
  { id: '2x1', columns: 4, rows: 2 },
  { id: '2x2', columns: 4, rows: 4 },
  { id: '3x2', columns: 6, rows: 4 },
] as const satisfies readonly [WidgetSize, ...WidgetSize[]];
export interface CalendarConfig {
  calendarId: string | null;
  timeZone: string;
  view: CalendarView;
}
const id = /^[A-Za-z0-9_-]{1,100}$/;
export function parseCalendarConfig(value: unknown): CalendarConfig {
  if (!value || typeof value !== 'object' || Array.isArray(value))
    throw new Error('日历组件配置无效。');
  const input = value as Record<string, unknown>;
  if (
    Object.keys(input).length !== 3 ||
    Object.keys(input).some((key) => !['calendarId', 'timeZone', 'view'].includes(key)) ||
    (input.calendarId !== null &&
      (typeof input.calendarId !== 'string' || !id.test(input.calendarId))) ||
    !(CALENDAR_VIEWS as readonly string[]).includes(input.view as string)
  )
    throw new Error('日历组件配置无效。');
  // Accept valid saved zones while displaying and editing every calendar locally.
  parseTimeZone(input.timeZone);
  return {
    calendarId: input.calendarId as string | null,
    timeZone: 'local',
    view: input.view as CalendarConfig['view'],
  };
}
export const calendarConfig = {
  version: 1,
  createDefault: (): CalendarConfig => ({ calendarId: null, timeZone: 'local', view: 'month' }),
  parse: parseCalendarConfig,
} as const;
export type CalendarSource =
  | { status: 'global'; config: CalendarConfig }
  | { status: 'bound'; sourceInstanceId: string; selectedItemId?: string; config: CalendarConfig }
  | { status: 'invalid'; reason: 'source' | 'calendar' };
export function resolveCalendarSource(
  params: Readonly<Record<string, unknown>>,
  instances: readonly WidgetInstance[] | undefined,
  calendars?: readonly { readonly id: string }[],
): CalendarSource {
  if (!Object.hasOwn(params, 'widget'))
    return { status: 'global', config: calendarConfig.createDefault() };
  const raw = params.widget;
  if (!raw || typeof raw !== 'object' || Array.isArray(raw))
    return { status: 'invalid', reason: 'source' };
  const route = raw as Record<string, unknown>;
  if (
    route.version !== 1 ||
    typeof route.sourceInstanceId !== 'string' ||
    !/^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/.test(route.sourceInstanceId) ||
    (route.selectedItemId !== undefined &&
      (typeof route.selectedItemId !== 'string' || !id.test(route.selectedItemId))) ||
    Object.keys(route).some(
      (key) => !['version', 'sourceInstanceId', 'selectedItemId'].includes(key),
    )
  )
    return { status: 'invalid', reason: 'source' };
  const source = instances?.find((instance) => instance.instanceId === route.sourceInstanceId);
  if (
    !source ||
    source.componentType !== CALENDAR_TYPE ||
    source.configVersion !== 1 ||
    !calendarSizes.some((size) => size.id === source.sizeId)
  )
    return { status: 'invalid', reason: 'source' };
  try {
    const config = parseCalendarConfig(source.config);
    if (
      config.calendarId &&
      calendars &&
      !calendars.some((calendar) => calendar.id === config.calendarId)
    )
      return { status: 'invalid', reason: 'calendar' };
    return {
      status: 'bound',
      config,
      sourceInstanceId: source.instanceId,
      ...(typeof route.selectedItemId === 'string' ? { selectedItemId: route.selectedItemId } : {}),
    };
  } catch {
    return { status: 'invalid', reason: 'source' };
  }
}
export function selectCalendarEvents<
  Event extends {
    readonly id: string;
    readonly calendarId: string;
    readonly allDay: boolean;
    readonly start: string;
    readonly end: string;
  },
>(events: readonly Event[], config: Pick<CalendarConfig, 'calendarId' | 'timeZone'>): Event[] {
  return events
    .filter((event) => config.calendarId === null || event.calendarId === config.calendarId)
    .sort((a, b) => {
      const key = (event: Event) =>
        event.allDay
          ? `${event.start}T00:00`
          : `${calendarDate(new Date(event.start), config.timeZone)}T${new Date(event.start).toISOString()}`;
      return key(a).localeCompare(key(b)) || a.id.localeCompare(b.id);
    });
}

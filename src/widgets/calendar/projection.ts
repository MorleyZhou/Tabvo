import { repository } from '../../data';
import type { WidgetSidebarProjection } from '../../widget-system/contract';
import {
  CALENDAR_PROJECTION_ID,
  calendarConfig,
  parseCalendarConfig,
  selectCalendarEvents,
  type CalendarConfig,
} from './config';
export interface CalendarListItem {
  readonly id: string;
  readonly calendarId: string;
  readonly title: string;
  readonly allDay: boolean;
  readonly start: string;
  readonly end: string;
  readonly timeZone: string;
}
type Scope = { calendarId: string | null; timeZone: string; view: CalendarConfig['view'] };
let revision = 0;
export const calendarProjection: WidgetSidebarProjection<CalendarConfig, Scope, CalendarListItem> =
  {
    id: CALENDAR_PROJECTION_ID,
    createScope(instance) {
      if (
        instance.componentType !== 'calendar' ||
        instance.configVersion !== calendarConfig.version
      )
        throw new Error('日历组件来源已失效。');
      return parseCalendarConfig(instance.config);
    },
    parseScope: parseCalendarConfig,
    async read(scope, signal) {
      const current = ++revision;
      const config = parseCalendarConfig(scope);
      signal.throwIfAborted();
      const snapshot = await repository.readSnapshot();
      signal.throwIfAborted();
      if (
        config.calendarId &&
        !snapshot.calendars.some((calendar) => calendar.id === config.calendarId)
      )
        throw new Error('此日历已被删除。');
      return {
        revision: current,
        items: selectCalendarEvents(snapshot.calendarEvents, config).map(
          ({ id, calendarId, title, allDay, start, end, timeZone }) => ({
            id,
            calendarId,
            title,
            allDay,
            start,
            end,
            timeZone,
          }),
        ),
      };
    },
    subscribe(scope, listener) {
      parseCalendarConfig(scope);
      return repository.subscribe(listener);
    },
  };

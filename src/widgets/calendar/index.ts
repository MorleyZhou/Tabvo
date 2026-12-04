import { CalendarDays } from 'lucide-react';
import type { ComponentModule, WidgetDefinition } from '../../widget-system/contract';
import {
  CALENDAR_TYPE,
  CALENDAR_VIEW_ID,
  CALENDAR_PROJECTION_ID,
  calendarConfig,
  calendarSizes,
  calendarTitle,
  type CalendarConfig,
} from './config';
export const calendarWidget: WidgetDefinition<CalendarConfig> = {
  type: CALENDAR_TYPE,
  apiVersion: 1,
  title: calendarTitle,
  icon: CalendarDays,
  category: 'tools',
  catalog: {
    description: {
      'zh-CN': '管理本地日历和日程，查看今日与近期安排。',
      en: 'Manage local calendars and events, with today’s and upcoming plans.',
    },
    accent: 'indigo',
  },
  sizes: calendarSizes,
  defaultSizeId: '2x1',
  multiplicity: { mode: 'multiple' },
  sidebar: { mode: 'list', viewId: CALENDAR_VIEW_ID, projectionId: CALENDAR_PROJECTION_ID },
  config: calendarConfig,
  async load() {
    const [{ CalendarWidget }, { CalendarSettings }, { CalendarPreview }] = await Promise.all([
      import('./Widget'),
      import('./Settings'),
      import('./Preview'),
    ]);
    return { View: CalendarWidget, Settings: CalendarSettings, Preview: CalendarPreview };
  },
};
export default {
  id: CALENDAR_TYPE,
  widget: calendarWidget,
  sidebar: {
    id: CALENDAR_VIEW_ID,
    title: calendarTitle,
    icon: 'calendar-days',
    load: async () => (await import('./view')).default,
  },
  projections: [
    {
      id: CALENDAR_PROJECTION_ID,
      load: async () => (await import('./projection')).calendarProjection,
    },
  ],
  document: { load: async () => ({ View: (await import('./DocumentPage')).DocumentPage }) },
} satisfies ComponentModule;

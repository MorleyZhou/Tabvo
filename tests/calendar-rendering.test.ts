import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
const data = vi.hoisted(() => ({
  snapshot: {
    calendars: [{ id: 'work', title: 'Work', color: '#FF6A4D' }],
    calendarEvents: [
      {
        id: 'next',
        calendarId: 'work',
        title: 'Team meeting',
        description: '',
        allDay: false,
        start: '2026-12-04T14:00:00Z',
        end: '2026-12-04T15:00:00Z',
        timeZone: 'UTC',
        revision: 0,
        createdAt: 0,
        updatedAt: 0,
      },
    ],
  },
}));
vi.mock('../src/ui/store', () => ({
  useTabvo: () => ({ snapshot: data.snapshot }),
  useT: () => (_zh: string, en: string) => en,
}));
vi.mock('../src/widgets/calendar/navigation', () => ({
  openCalendarFromWidget: vi.fn(async () => {}),
}));
import { CalendarSurface } from '../src/widgets/calendar/CalendarSurface';
import { CalendarWidget } from '../src/widgets/calendar/Widget';
import { CalendarPreview } from '../src/widgets/calendar/Preview';
import { calendarWidget } from '../src/widgets/calendar';
import { calendarDate } from '../src/widgets/calendar/dates';
import type { WidgetHostContext, WidgetInstance } from '../src/widget-system/contract';
import type { CalendarConfig } from '../src/widgets/calendar/config';
const events = [
  {
    id: 'all',
    calendarId: 'work',
    title: 'Conference',
    allDay: true,
    start: '2026-12-04',
    end: '2026-12-05',
    timeZone: 'UTC',
  },
  {
    id: 'a',
    calendarId: 'work',
    title: 'First meeting',
    allDay: false,
    start: '2026-12-04T09:00:00Z',
    end: '2026-12-04T10:00:00Z',
    timeZone: 'UTC',
  },
  {
    id: 'b',
    calendarId: 'work',
    title: 'Second meeting',
    allDay: false,
    start: '2026-12-04T09:30:00Z',
    end: '2026-12-04T10:30:00Z',
    timeZone: 'UTC',
  },
];
const ctx: WidgetHostContext<CalendarConfig> = {
  language: 'en',
  editing: false,
  visibility: 'active',
  signal: new AbortController().signal,
  updateConfig: vi.fn(async () => {}),
  requestSize: vi.fn(async () => {}),
  openSidebar: vi.fn(async () => {}),
  reportError: vi.fn(),
};
beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date('2026-12-04T12:00:00Z'));
  vi.clearAllMocks();
});
afterEach(() => vi.useRealTimers());
describe('calendar view and compact-card rendering', () => {
  it.each(['day', 'week', 'agenda'] as const)(
    'renders the %s schedule with separate all-day content and every overlapping event',
    (view) => {
      const html = renderToStaticMarkup(
        createElement(CalendarSurface, {
          view,
          date: '2026-12-04',
          today: '2026-12-04',
          now: new Date(),
          zone: 'UTC',
          language: 'en',
          events,
          calendars: data.snapshot.calendars,
          onDate: () => {},
          onEvent: () => {},
          onCreate: () => {},
        }),
      );
      expect(html).toContain('aria-label="All day"');
      expect(html).toContain('Conference');
      expect(html).toContain('First meeting');
      expect(html).toContain('Second meeting');
      expect(html).toContain('2 overlapping events');
    },
  );
  it('shows month event summaries with an explicit route to hidden events', () => {
    const html = renderToStaticMarkup(
      createElement(CalendarSurface, {
        view: 'month',
        date: '2026-12-04',
        today: '2026-12-04',
        now: new Date(),
        zone: 'UTC',
        language: 'en',
        events,
        calendars: data.snapshot.calendars,
        onDate: () => {},
        onEvent: () => {},
        onCreate: () => {},
      }),
    );
    expect(html).toContain('Conference');
    expect(html).toContain('First meeting');
    expect(html).toContain('+1 more');
  });
  it.each(['1x1', '2x1', '2x2', '3x2'])(
    'keeps %s to a single full-calendar entry without redundant navigation controls',
    (sizeId) => {
      const size = calendarWidget.sizes.find((value) => value.id === sizeId)!;
      const instance: WidgetInstance<CalendarConfig> = {
        instanceId: 'calendar-a',
        componentType: 'calendar',
        sizeId,
        configVersion: 1,
        revision: 0,
        config: { calendarId: null, timeZone: 'UTC', view: 'month' },
      };
      const html = renderToStaticMarkup(createElement(CalendarWidget, { instance, size, ctx }));
      expect(html.match(/<button\b/g)).toHaveLength(1);
      expect(html).toContain('open calendar');
      expect(html).not.toContain('calendar-month-nav');
      if (sizeId !== '1x1') expect(html).toContain('Team meeting');
      const preview = renderToStaticMarkup(
        createElement(CalendarPreview, { instance, size, language: 'en' }),
      );
      expect(preview).toContain('Calendar &amp; upcoming events');
      expect(ctx.openSidebar).not.toHaveBeenCalled();
      expect(vi.getTimerCount()).toBe(0);
    },
  );
  it('shows the local date and scoped event count in the one-cell entry without exposing event titles', () => {
    vi.setSystemTime(new Date('2026-12-04T14:30:00Z'));
    const size = calendarWidget.sizes.find((value) => value.id === 'compact')!;
    const instance: WidgetInstance<CalendarConfig> = {
      instanceId: 'calendar-compact',
      componentType: 'calendar',
      sizeId: 'compact',
      configVersion: 1,
      revision: 0,
      config: { calendarId: 'work', timeZone: 'local', view: 'month' },
    };
    const html = renderToStaticMarkup(createElement(CalendarWidget, { instance, size, ctx }));
    expect(html.match(/<button\b/g)).toHaveLength(1);
    const today = calendarDate(new Date(), 'local');
    expect(html).toContain(`Work · ${today}`);
    expect(html).toContain(`>${Number(today.slice(8))}</strong>`);
    expect(html).toContain('1 event today');
    expect(html).toContain('1 event</span>');
    expect(html).not.toContain('Team meeting');
    const preview = renderToStaticMarkup(
      createElement(CalendarPreview, { instance, size, language: 'en' }),
    );
    expect(preview).not.toMatch(/<(button|input|select|a)\b/);
    expect(preview).toContain('Fri');
    expect(preview).toContain('2 events');
    expect(preview).not.toContain('Team meeting');
    expect(ctx.openSidebar).not.toHaveBeenCalled();
    expect(vi.getTimerCount()).toBe(0);
  });

  it('does not include another calendar in its count and remains disabled during editing or suspension', () => {
    vi.setSystemTime(new Date('2026-12-04T14:30:00Z'));
    const size = calendarWidget.sizes.find((value) => value.id === 'compact')!;
    const instance: WidgetInstance<CalendarConfig> = {
      instanceId: 'calendar-compact',
      componentType: 'calendar',
      sizeId: size.id,
      configVersion: 1,
      revision: 0,
      config: { calendarId: 'work', timeZone: 'local', view: 'month' },
    };
    const previous = data.snapshot.calendarEvents;
    data.snapshot.calendarEvents = [
      ...previous,
      { ...previous[0]!, id: 'unrelated', calendarId: 'personal' },
    ];
    try {
      const html = renderToStaticMarkup(createElement(CalendarWidget, { instance, size, ctx }));
      expect(html).toContain('1 event today');
      expect(html).not.toContain('2 events today');
      const aborted = new AbortController();
      aborted.abort();
      for (const disabledCtx of [
        { ...ctx, editing: true },
        { ...ctx, visibility: 'suspended' as const },
        { ...ctx, signal: aborted.signal },
      ]) {
        const disabled = renderToStaticMarkup(
          createElement(CalendarWidget, { instance, size, ctx: disabledCtx }),
        );
        expect(disabled).toMatch(/<button[^>]*disabled/);
      }
      const missing = renderToStaticMarkup(
        createElement(CalendarWidget, {
          instance: { ...instance, config: { ...instance.config, calendarId: 'deleted' } },
          size,
          ctx,
        }),
      );
      expect(missing).toContain('Calendar deleted');
      expect(missing).not.toContain('1 event today');
    } finally {
      data.snapshot.calendarEvents = previous;
    }
  });
});

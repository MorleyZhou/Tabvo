import { useMemo } from 'react';
import { Button } from '../../components/ui/button';
import type { WidgetViewProps } from '../../widget-system/contract';
import { useTabvo, useT } from '../../ui/store';
import { selectCalendarEvents, type CalendarConfig } from './config';
import { calendarDate, eventRangeLabel } from './dates';
import { useCalendarNow } from './useNow';
import { browseItemId, eventsOnDate } from './views';
import { openCalendarFromWidget } from './navigation';
import './styles.css';
export function CalendarWidget({ instance, size, ctx }: WidgetViewProps<CalendarConfig>) {
  const { snapshot } = useTabvo();
  const t = useT();
  const config = instance.config;
  const disabled = ctx.editing || ctx.visibility !== 'active' || ctx.signal.aborted;
  const now = useCalendarNow(ctx.visibility === 'active', ctx.signal);
  const today = calendarDate(now, 'local');
  const calendar = snapshot?.calendars.find((calendar) => calendar.id === config.calendarId);
  const missing = config.calendarId !== null && !calendar;
  const events = useMemo(
    () =>
      missing
        ? []
        : selectCalendarEvents(snapshot?.calendarEvents ?? [], {
            calendarId: config.calendarId,
            timeZone: 'local',
          }),
    [snapshot?.calendarEvents, config.calendarId, missing],
  );
  const compact = size.id === 'compact' || size.id === '1x1' || size.id === '2x1';
  const upcoming = events
    .filter((event) => (event.allDay ? event.end > today : new Date(event.end) > now))
    .slice(0, size.id === '1x1' ? 0 : size.id === '2x1' ? 1 : size.id === '3x2' ? 4 : 3);
  const count = eventsOnDate(events, today, 'local').length;
  const open = () => {
    if (ctx.editing || ctx.visibility !== 'active' || ctx.signal.aborted) return;
    void openCalendarFromWidget(
      instance.instanceId,
      browseItemId(config.view, today, config.calendarId),
    ).catch(ctx.reportError);
  };
  const weekday = new Date(today + 'T12:00:00Z').toLocaleDateString(
    ctx.language === 'en' ? 'en-US' : 'zh-CN',
    {
      timeZone: 'UTC',
      weekday: 'short',
      month: compact ? undefined : 'short',
    },
  );
  if (size.id === 'compact') {
    const countLabel = count === 1 ? '1 event' : count + ' events';
    const description = [
      calendar?.title ?? t('日历', 'Calendar'),
      today,
      weekday,
      missing
        ? t('日历已删除', 'Calendar deleted')
        : t('今天 ' + count + ' 项日程', countLabel + ' today'),
    ].join(' · ');
    return (
      <section className="calendar-card calendar-card-compact" data-size={size.id}>
        <Button
          type="button"
          variant="ghost"
          data-widget-drag-surface
          className="calendar-card-entry"
          disabled={disabled}
          aria-label={description + t('，打开完整日历', ', open calendar')}
          title={description}
          onClick={open}
        >
          <span className="calendar-summary-date">
            <small>{weekday}</small>
            <strong>{Number(today.slice(8))}</strong>
          </span>
          <span className="calendar-compact-count">
            {missing ? t('已删除', 'Deleted') : t(count + ' 项', countLabel)}
          </span>
        </Button>
      </section>
    );
  }
  return (
    <section
      className="calendar-card"
      data-size={size.id}
      aria-label={t('日历卡片', 'Calendar card')}
    >
      <Button
        variant="ghost"
        data-widget-drag-surface
        className="calendar-card-entry"
        disabled={disabled}
        aria-label={t(today + '，打开完整日历', today + ', open calendar')}
        onClick={open}
      >
        <span className="calendar-summary-heading">
          <span className="calendar-summary-date">
            <small>{weekday}</small>
            <strong>{Number(today.slice(8))}</strong>
          </span>
          <span className="calendar-summary-copy">
            <strong>{calendar?.title ?? t('日历', 'Calendar')}</strong>
            <small>
              {missing
                ? t('日历已删除', 'Calendar deleted')
                : count
                  ? t('今天 ' + count + ' 项日程', count + ' events today')
                  : t('今天没有日程', 'No events today')}
            </small>
          </span>
        </span>
        {size.id !== '1x1' && !missing && (
          <span className="calendar-summary-events">
            {upcoming.map((event) => (
              <span key={event.id} className="calendar-summary-event">
                <i
                  aria-hidden="true"
                  style={{
                    background:
                      snapshot?.calendars.find((calendar) => calendar.id === event.calendarId)
                        ?.color ?? 'var(--primary)',
                  }}
                />
                <span>
                  <strong>{event.title}</strong>
                  <small>{eventRangeLabel(event, 'local', ctx.language)}</small>
                </span>
              </span>
            ))}
            {!upcoming.length && (
              <span className="calendar-empty">{t('近期没有日程', 'No upcoming events')}</span>
            )}
          </span>
        )}
      </Button>
    </section>
  );
}

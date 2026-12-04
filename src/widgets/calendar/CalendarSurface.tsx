import { useState } from 'react';
import { Plus } from 'lucide-react';
import { Button } from '../../components/ui/button';
import { Input } from '../../components/ui/input';
import { monthDays, wallTimeAt, type CalendarLanguage } from './dates';
import {
  defaultDraftRange,
  eventsOnDate,
  groupOverlappingEvents,
  rangeDates,
  type CalendarView,
} from './views';
import type { CalendarListItem } from './projection';
import { EventRow } from './EventRow';

type CalendarColor = { readonly id: string; readonly color: string };
interface SurfaceProps {
  view: CalendarView;
  date: string;
  today: string;
  now: Date;
  zone: string;
  language: CalendarLanguage;
  events: readonly CalendarListItem[];
  calendars: readonly CalendarColor[];
  onDate: (date: string, view?: CalendarView) => void;
  onEvent: (id: string) => void;
  onCreate: (date: string, time?: string) => void;
}
const dayLabel = (day: string, language: CalendarLanguage) =>
  new Date(`${day}T12:00:00Z`).toLocaleDateString(language === 'en' ? 'en-US' : 'zh-CN', {
    timeZone: 'UTC',
    month: 'short',
    day: 'numeric',
    weekday: 'short',
  });

export function CalendarSurface(props: SurfaceProps) {
  if (props.view === 'month') return <MonthSurface {...props} />;
  const days = rangeDates(props.date, props.view);
  return (
    <div className={`calendar-schedule calendar-schedule-${props.view}`}>
      {days.map((day) => (
        <DayColumn key={`${day}:${props.zone}`} {...props} date={day} />
      ))}
    </div>
  );
}
function MonthSurface({
  date,
  today,
  events,
  calendars,
  zone,
  language,
  onDate,
  onEvent,
  onCreate,
}: SurfaceProps) {
  const labels =
    language === 'en'
      ? ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']
      : ['周一', '周二', '周三', '周四', '周五', '周六', '周日'];
  return (
    <div className="calendar-full-month">
      <div className="calendar-full-weekdays" aria-hidden="true">
        {labels.map((label) => (
          <span key={label}>{label}</span>
        ))}
      </div>
      <div className="calendar-month-board">
        {monthDays(date.slice(0, 7)).map((cell, index) => {
          const day = cell.date;
          const matching = day ? eventsOnDate(events, day, zone) : [];
          return (
            <div
              key={day ?? index}
              className="calendar-month-cell"
              data-outside={!cell.current || undefined}
              data-selected={day === date || undefined}
              data-today={day === today || undefined}
              onDoubleClick={(event) => {
                if (day && event.target instanceof Element && !event.target.closest('button'))
                  onCreate(day);
              }}
            >
              {day && (
                <>
                  <Button
                    variant="ghost"
                    size="icon-sm"
                    className="calendar-cell-date"
                    aria-label={day}
                    aria-current={day === today ? 'date' : undefined}
                    onClick={() => onDate(day)}
                  >
                    {Number(day.slice(8))}
                  </Button>
                  <div className="calendar-month-items">
                    {matching.slice(0, 2).map((event) => (
                      <Button
                        key={event.id}
                        variant="ghost"
                        className="calendar-month-event"
                        title={event.title}
                        style={
                          {
                            '--event-color':
                              calendars.find((calendar) => calendar.id === event.calendarId)
                                ?.color ?? 'var(--primary)',
                          } as React.CSSProperties
                        }
                        onClick={() => onEvent(event.id)}
                      >
                        {!event.allDay && (
                          <time dateTime={event.start}>
                            {wallTimeAt(new Date(event.start), zone).slice(11)}
                          </time>
                        )}
                        <span>{event.title}</span>
                      </Button>
                    ))}
                    {matching.length > 2 && (
                      <Button
                        variant="ghost"
                        size="xs"
                        className="calendar-more-events"
                        onClick={() => onDate(day, 'day')}
                      >
                        {language === 'en'
                          ? `+${matching.length - 2} more`
                          : `还有 ${matching.length - 2} 项`}
                      </Button>
                    )}
                  </div>
                </>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
function DayColumn({
  date,
  today,
  now,
  zone,
  language,
  events,
  calendars,
  view,
  onDate,
  onEvent,
  onCreate,
}: SurfaceProps) {
  const matching = eventsOnDate(events, date, zone);
  const allDay = matching.filter((event) => event.allDay);
  const groups = groupOverlappingEvents(matching);
  const [time, setTime] = useState(() => defaultDraftRange(date, now, zone).startTime.slice(11));
  const row = (event: CalendarListItem) => (
    <EventRow
      key={event.id}
      event={event}
      zone={zone}
      language={language}
      color={calendars.find((calendar) => calendar.id === event.calendarId)?.color}
      open={() => onEvent(event.id)}
    />
  );
  return (
    <section
      className="calendar-day-column"
      data-today={date === today || undefined}
      aria-label={dayLabel(date, language)}
    >
      <header>
        <Button variant="ghost" onClick={() => onDate(date, view === 'week' ? 'day' : view)}>
          {dayLabel(date, language)}
        </Button>
      </header>
      <section
        className="calendar-all-day-zone"
        aria-label={language === 'en' ? 'All day' : '全天'}
      >
        <div className="calendar-zone-heading">
          <span>{language === 'en' ? 'All day' : '全天'}</span>
          <Button
            variant="ghost"
            size="icon-xs"
            aria-label={
              language === 'en' ? `Add all-day event on ${date}` : `新建 ${date} 全天日程`
            }
            onClick={() => onCreate(date)}
          >
            <Plus size={13} />
          </Button>
        </div>
        {allDay.map(row)}
        {!allDay.length && <span className="calendar-zone-empty">—</span>}
      </section>
      <div
        className="calendar-timed-events"
        aria-label={language === 'en' ? 'Scheduled events' : '定时日程'}
      >
        {groups.map((group) => (
          <section
            className="calendar-overlap-group"
            key={group.events[0]!.id}
            data-overlapping={group.concurrent > 1 || undefined}
          >
            {group.concurrent > 1 && (
              <small>
                {language === 'en'
                  ? `${group.concurrent} overlapping events`
                  : `${group.concurrent} 项日程同时进行`}
              </small>
            )}
            <div>{group.events.map(row)}</div>
          </section>
        ))}
        {!groups.length && (
          <p className="calendar-empty">
            {language === 'en' ? 'No scheduled events' : '暂无定时日程'}
          </p>
        )}
      </div>
      <div className="calendar-slot-create">
        <Input
          type="time"
          value={time}
          aria-label={language === 'en' ? `New event time on ${date}` : `${date} 新日程时间`}
          onChange={(event) => setTime(event.target.value)}
        />
        <Button
          variant="ghost"
          size="sm"
          disabled={!/^([01]\d|2[0-3]):[0-5]\d$/.test(time)}
          onClick={() => onCreate(date, time)}
        >
          <Plus size={14} />
          {language === 'en' ? 'Event' : '日程'}
        </Button>
      </div>
    </section>
  );
}

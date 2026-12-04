import { useEffect, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight, PanelLeft, Plus, ArrowLeft } from 'lucide-react';
import { Button } from '../../components/ui/button';
import { Empty } from '../../ui/primitives';
import { notice, useTabvo, useT } from '../../ui/store';
import type { CalendarEvent } from '../../data/types';
import type { ComponentDocumentProps } from '../../widget-system/contract';
import { buildWorkspaceHash, readWorkspaceRoute } from '../../platform/workspace';
import { calendarConfig, resolveCalendarSource, selectCalendarEvents } from './config';
import { calendarDate } from './dates';
import {
  CALENDAR_VIEWS,
  browseItemId,
  defaultDraftRange,
  draftItemId,
  eventStartDate,
  moveViewDate,
  rangeDates,
  readCalendarDestination,
  resolveBrowseContext,
  type CalendarView,
} from './views';
import { useCalendarNow } from './useNow';
import { navigateCalendar, navigateCalendarWithSidebar, showCalendarSidebar } from './navigation';
import { CalendarSurface } from './CalendarSurface';
import { EventForm, DeleteDialog, type DeleteTarget } from './forms';
import './styles.css';

export function DocumentPage({ route }: ComponentDocumentProps) {
  const { snapshot } = useTabvo();
  const t = useT();
  const now = useCalendarNow();
  const calendars = snapshot?.calendars ?? [];
  const source = resolveCalendarSource(
    route.sidebarLink?.sourceInstanceId
      ? { widget: { version: 1, sourceInstanceId: route.sidebarLink.sourceInstanceId } }
      : {},
    snapshot?.settings.workbench?.instances,
    calendars,
  );
  const config = source.status === 'invalid' ? calendarConfig.createDefault() : source.config;
  const today = calendarDate(now, config.timeZone);
  const context =
    (route.sidebarLink?.sourceInstanceId ?? 'global') +
    ':' +
    (route.sidebarLink?.token ?? 'unlinked');
  const destination = readCalendarDestination(
    route.kind === 'component' ? route.itemId : undefined,
  );
  const eventId = destination?.kind === 'event' ? destination.id : undefined;
  const liveEvent = snapshot?.calendarEvents.find((event) => event.id === eventId);
  const cached = useRef<CalendarEvent | null>(null);
  if (liveEvent) cached.current = liveEvent;
  const [created, setCreated] = useState<CalendarEvent | null>(null);
  const event =
    liveEvent ??
    (created?.id === eventId ? created : undefined) ??
    (cached.current?.id === eventId ? cached.current : undefined);
  const lastBrowse = useRef({
    session: context,
    date: liveEvent ? eventStartDate(liveEvent, config.timeZone) : today,
    view: config.view,
    calendarId: config.calendarId,
  });
  lastBrowse.current = resolveBrowseContext(
    lastBrowse.current,
    context,
    destination,
    config,
    today,
    liveEvent ? eventStartDate(liveEvent, config.timeZone) : undefined,
  );
  const date =
    destination?.kind === 'draft'
      ? destination.date
      : destination?.kind === 'browse'
        ? destination.date
        : event
          ? eventStartDate(event, config.timeZone)
          : lastBrowse.current.date;
  const view =
    destination?.kind === 'browse' ? (destination.view ?? config.view) : lastBrowse.current.view;
  const restricted = source.status === 'bound' ? source.config.calendarId : null;
  const requestedCalendar =
    destination?.kind === 'browse' || destination?.kind === 'draft'
      ? (destination.calendarId ?? null)
      : lastBrowse.current.calendarId;
  const calendarId = restricted ?? requestedCalendar;
  const invalid = source.status === 'invalid';
  const missingCalendar =
    calendarId !== null && !calendars.some((calendar) => calendar.id === calendarId);
  const outside = !!event && restricted !== null && event.calendarId !== restricted;
  const unavailable = invalid || missingCalendar || outside;
  const formKey =
    context +
    ':' +
    (eventId ??
      (destination?.kind === 'draft'
        ? 'draft:' + (route.kind === 'component' ? route.itemId : '')
        : 'browse'));
  const shown = useRef<string | null>(null);
  const editing = !!eventId || destination?.kind === 'draft';
  if (!unavailable && editing && (event || destination?.kind === 'draft')) shown.current = formKey;
  const retained = unavailable && shown.current === formKey;
  const [deletion, setDeletion] = useState<{
    sequence: number;
    target: DeleteTarget;
    open: boolean;
  } | null>(null);
  const sequence = useRef(0);
  useEffect(() => {
    if (created && snapshot?.calendarEvents.some((item) => item.id === created.id))
      setCreated(null);
  }, [created, snapshot]);
  const routeCurrent = () =>
    buildWorkspaceHash(readWorkspaceRoute(window.location.hash)) === buildWorkspaceHash(route);
  function browse(nextDate: string, nextView = view, reveal = false) {
    const item = browseItemId(nextView, nextDate, calendarId);
    lastBrowse.current = { session: context, date: nextDate, view: nextView, calendarId };
    if (reveal) void navigateCalendarWithSidebar(item, route.sidebarLink).catch(notice);
    else navigateCalendar(item, route.sidebarLink);
  }
  function create(day: string, time?: string) {
    const item = draftItemId(day, time, calendarId, view);
    void navigateCalendarWithSidebar(item, {
      token: crypto.randomUUID(),
      ...(route.sidebarLink?.sourceInstanceId
        ? { sourceInstanceId: route.sidebarLink.sourceInstanceId }
        : {}),
    }).catch(notice);
  }
  function accepted(saved: CalendarEvent) {
    if (!routeCurrent()) return;
    cached.current = saved;
    if (!eventId) setCreated(saved);
    navigateCalendar(saved.id, route.sidebarLink);
  }
  function back() {
    const previous = lastBrowse.current;
    navigateCalendar(
      browseItemId(previous.view, previous.date, restricted ?? previous.calendarId),
      route.sidebarLink,
    );
  }
  function move(direction: -1 | 1) {
    try {
      browse(moveViewDate(date, view, direction));
    } catch (error) {
      notice(error);
    }
  }
  const canMove = (direction: -1 | 1) => {
    try {
      moveViewDate(date, view, direction);
      return true;
    } catch {
      return false;
    }
  };
  const events =
    !snapshot || invalid || missingCalendar
      ? []
      : selectCalendarEvents(snapshot.calendarEvents, { calendarId, timeZone: config.timeZone });
  const locale = snapshot?.settings.language === 'en' ? 'en-US' : 'zh-CN';
  const title = new Date(date + 'T12:00:00Z').toLocaleDateString(locale, {
    timeZone: 'UTC',
    year: 'numeric',
    month: 'long',
    ...(view === 'month' ? {} : { day: 'numeric' as const }),
  });
  const labels: Record<CalendarView, string> = {
    day: t('日', 'Day'),
    week: t('周', 'Week'),
    month: t('月', 'Month'),
    agenda: t('议程', 'Agenda'),
  };
  if (!snapshot) return null;
  return (
    <section className="calendar-workbench" aria-label={t('日历工作台', 'Calendar workspace')}>
      <header className="calendar-toolbar">
        <div className="calendar-toolbar-date">
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label={t('打开日历侧栏', 'Open calendar sidebar')}
            title={t('日历与日期', 'Calendars and dates')}
            onClick={() =>
              void showCalendarSidebar(route, { date, view, calendarId }).catch(notice)
            }
          >
            <PanelLeft size={17} />
          </Button>
          <h1>{title}</h1>
        </div>
        <div className="calendar-toolbar-navigation">
          <Button variant="outline" size="sm" onClick={() => browse(today)}>
            {t('今天', 'Today')}
          </Button>
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label={t('上一个范围', 'Previous range')}
            disabled={!canMove(-1)}
            onClick={() => move(-1)}
          >
            <ChevronLeft size={16} />
          </Button>
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label={t('下一个范围', 'Next range')}
            disabled={!canMove(1)}
            onClick={() => move(1)}
          >
            <ChevronRight size={16} />
          </Button>
        </div>
        <div className="calendar-segments" role="group" aria-label={t('日历视图', 'Calendar view')}>
          {CALENDAR_VIEWS.map((item) => (
            <Button
              key={item}
              variant="ghost"
              size="sm"
              aria-pressed={view === item}
              onClick={() => browse(date, item)}
            >
              {labels[item]}
            </Button>
          ))}
        </div>
        <Button
          size="sm"
          disabled={invalid || missingCalendar}
          onClick={() =>
            calendars.length
              ? create(
                  date,
                  view === 'month'
                    ? undefined
                    : defaultDraftRange(date, now, config.timeZone).startTime.slice(11),
                )
              : void showCalendarSidebar(route, { date, view, calendarId }).catch(notice)
          }
        >
          <Plus size={15} />
          {t('日程', 'Event')}
        </Button>
      </header>
      <p className="calendar-workbench-context">
        {calendarId
          ? (calendars.find((item) => item.id === calendarId)?.title ??
            t('日历不可用', 'Calendar unavailable'))
          : t('全部日历', 'All calendars')}
        {view === 'week' || view === 'agenda'
          ? ' · ' + rangeDates(date, view)[0] + ' – ' + rangeDates(date, view).at(-1)
          : ''}
      </p>
      <div className="calendar-stage" data-editing={editing || undefined}>
        <div className="calendar-canvas">
          {invalid || missingCalendar ? (
            <Empty title={t('来源日历不可用', 'The source calendar is unavailable')} />
          ) : (
            <CalendarSurface
              view={view}
              date={date}
              today={today}
              now={now}
              zone={config.timeZone}
              language={snapshot.settings.language}
              events={events}
              calendars={calendars}
              onDate={(day, nextView) => browse(day, nextView ?? view, true)}
              onEvent={(id) =>
                void navigateCalendarWithSidebar(id, route.sidebarLink).catch(notice)
              }
              onCreate={create}
            />
          )}
          {!calendars.length && !invalid && (
            <div className="calendar-start-hint">
              <span>
                {t(
                  '在侧栏创建第一份日历，开始安排日程。',
                  'Create your first calendar in the sidebar to get started.',
                )}
              </span>
              <Button
                variant="ghost"
                size="sm"
                onClick={() =>
                  void showCalendarSidebar(route, { date, view, calendarId }).catch(notice)
                }
              >
                {t('打开侧栏', 'Open sidebar')}
              </Button>
            </div>
          )}
        </div>
        <section
          className="calendar-inspector"
          hidden={!editing}
          aria-label={t('日程详情', 'Event details')}
        >
          {editing && (
            <>
              <Button className="calendar-inspector-back" variant="ghost" size="sm" onClick={back}>
                <ArrowLeft size={15} />
                {t('返回日历', 'Back to calendar')}
              </Button>
              {retained && (
                <p className="calendar-error" role="alert">
                  {t(
                    '来源日历已删除或更改。输入已保留供复制，暂时无法保存。',
                    'The source calendar was deleted or changed. Your input is kept for copying; saving is unavailable.',
                  )}
                </p>
              )}
              {eventId ? (
                event && ((!unavailable && !outside) || retained) ? (
                  <EventForm
                    key={formKey}
                    event={event}
                    deleted={!liveEvent && created?.id !== eventId}
                    unavailable={unavailable}
                    calendars={invalid ? [] : calendars}
                    initialCalendarId={event.calendarId}
                    initialDay={date}
                    onSaved={accepted}
                    onCancel={back}
                    onDelete={() =>
                      setDeletion({
                        sequence: ++sequence.current,
                        target: { kind: 'event', id: event.id, title: event.title },
                        open: true,
                      })
                    }
                  />
                ) : (
                  <Empty title={t('此日程不可用', 'This event is unavailable')} />
                )
              ) : destination?.kind === 'draft' && (!unavailable || retained) ? (
                <EventForm
                  key={formKey}
                  unavailable={unavailable}
                  calendars={
                    invalid ? [] : calendars.filter((item) => !restricted || item.id === restricted)
                  }
                  initialCalendarId={calendarId}
                  initialDay={destination.date}
                  initialTime={destination.time}
                  onSaved={accepted}
                  onCancel={back}
                />
              ) : null}
            </>
          )}
        </section>
      </div>
      {deletion && (
        <DeleteDialog
          key={deletion.sequence}
          target={deletion.target}
          open={deletion.open}
          close={() =>
            setDeletion((current) =>
              current?.sequence === deletion.sequence ? { ...current, open: false } : current,
            )
          }
          complete={(open) => {
            if (!open)
              setDeletion((current) =>
                current?.sequence === deletion.sequence && !current.open ? null : current,
              );
          }}
          deleted={() => {
            if (routeCurrent()) back();
          }}
        />
      )}
    </section>
  );
}

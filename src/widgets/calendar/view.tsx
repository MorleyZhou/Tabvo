import { useEffect, useRef, useState } from 'react';
import { CalendarDays, ChevronDown, Pencil, Plus, Trash2 } from 'lucide-react';
import { Button } from '../../components/ui/button';
import { Input } from '../../components/ui/input';
import { Label } from '../../components/ui/label';
import { NativeSelect, NativeSelectOption } from '../../components/ui/native-select';
import { RadioGroup, RadioGroupItem } from '../../components/ui/radio-group';
import { createReactView, type ViewProps } from '../../host/react-view';
import { Empty } from '../../ui/primitives';
import { act, translate, useTabvo, useT } from '../../ui/store';
import { useComponents } from '../../widget-system/react';
import { useSidebarProjection } from '../../widget-system/useSidebarProjection';
import { readWorkspaceSidebarCommand } from '../../platform/workspace-link';
import { CALENDAR_PROJECTION_ID, calendarConfig, resolveCalendarSource } from './config';
import type { CalendarListItem } from './projection';
import type { Calendar as LocalCalendar } from '../../data/types';
import {
  CalendarSidebarNavigationGate,
  openCalendarBrowse,
  openCalendarWorkspace,
  type PrepareCalendarNavigation,
} from './navigation';
import { EventRow } from './EventRow';
import { CalendarDialog, DeleteDialog, type DeleteTarget } from './forms';
import { calendarDate, isCalendarDate } from './dates';
import { useCalendarNow } from './useNow';
import {
  draftItemId,
  eventStartDate,
  eventsOnDate,
  readCalendarDestination,
  type CalendarView,
} from './views';
import './styles.css';

function CalendarSidebar(props: ViewProps) {
  const command = readWorkspaceSidebarCommand(props.params);
  const raw = props.params.widget;
  const source =
    raw &&
    typeof raw === 'object' &&
    !Array.isArray(raw) &&
    'sourceInstanceId' in raw &&
    typeof raw.sourceInstanceId === 'string'
      ? raw.sourceInstanceId
      : 'global';
  const scope = JSON.stringify([Object.hasOwn(props.params, 'widget'), source]);
  const gate = useRef(new CalendarSidebarNavigationGate()).current;
  const activeSession = useRef({ scope, token: command?.token });
  activeSession.current = { scope, token: command?.token };
  gate.update(scope, command?.token);
  useEffect(() => {
    gate.update(activeSession.current.scope, activeSession.current.token);
    return () => gate.clear();
  }, [gate]);
  return (
    <CalendarSidebarSession
      key={JSON.stringify([scope, command?.token ?? 'standalone'])}
      {...props}
      prepareNavigation={(target) => gate.begin(scope, command?.token, target.token)}
    />
  );
}
function CalendarSidebarSession({
  params,
  prepareNavigation,
}: ViewProps & { prepareNavigation: PrepareCalendarNavigation }) {
  const { snapshot } = useTabvo();
  const t = useT();
  const registry = useComponents();
  const now = useCalendarNow();
  const source = resolveCalendarSource(
    params,
    snapshot?.settings.workbench?.instances,
    snapshot?.calendars,
  );
  const config = source.status === 'invalid' ? calendarConfig.createDefault() : source.config;
  const today = calendarDate(now, config.timeZone);
  const [date, setDate] = useState(today);
  const [wantedView, setWantedView] = useState<CalendarView>(config.view);
  const [visibleCalendar, setVisibleCalendar] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  const [range, setRange] = useState('day');
  const [expanded, setExpanded] = useState(true);
  const instance =
    source.status === 'bound'
      ? snapshot?.settings.workbench?.instances.find(
          (entry) => entry.instanceId === source.sourceInstanceId,
        )
      : undefined;
  const projection = useSidebarProjection<CalendarListItem>(
    registry,
    CALENDAR_PROJECTION_ID,
    source.status === 'global'
      ? { scope: { ...source.config } }
      : source.status === 'bound' && instance
        ? { instance }
        : null,
  );
  const command = readWorkspaceSidebarCommand(params);
  const requested = source.status === 'bound' ? source.selectedItemId : command?.selectedItemId;
  const destination = readCalendarDestination(requested);
  const selectedEvent =
    destination?.kind === 'event'
      ? projection.items.find((event) => event.id === destination.id)
      : undefined;
  const sourceKey = source.status === 'bound' ? source.sourceInstanceId : source.status;
  const context = sourceKey + ':' + (command?.token ?? 'standalone');
  const contextRef = useRef(context);
  contextRef.current = context;
  const [calendarDialog, setCalendarDialog] = useState<{
    sequence: number;
    context: string;
    calendar: LocalCalendar | null;
    open: boolean;
  } | null>(null);
  const [deletion, setDeletion] = useState<{
    sequence: number;
    target: DeleteTarget;
    open: boolean;
  } | null>(null);
  const sequence = useRef(0);
  const rawSelection = params.calendarSelection;
  const selection =
    rawSelection && typeof rawSelection === 'object' && !Array.isArray(rawSelection)
      ? (rawSelection as Record<string, unknown>)
      : undefined;
  const requestedSelection =
    typeof selection?.date === 'string'
      ? readCalendarDestination(
          'browse-' +
            (typeof selection.view === 'string' ? selection.view : config.view) +
            '-' +
            selection.date +
            (typeof selection.calendarId === 'string' ? '-' + selection.calendarId : ''),
        )
      : undefined;
  useEffect(() => {
    const target =
      destination?.kind === 'browse' || destination?.kind === 'draft'
        ? destination
        : requestedSelection;
    if (target?.kind === 'browse' || target?.kind === 'draft') {
      setDate(target.date);

      setVisibleCalendar(target.calendarId ?? null);
      if (target.kind === 'browse' && target.view) setWantedView(target.view);
    } else if (selectedEvent) {
      const day = eventStartDate(selectedEvent, config.timeZone);
      setDate(day);
    }
  }, [
    requested,
    sourceKey,
    command?.token,
    selectedEvent?.start,
    selectedEvent?.allDay,
    config.timeZone,
    selection?.date,
    selection?.view,
    selection?.calendarId,
  ]);
  useEffect(() => {
    setQuery('');
  }, [sourceKey, command?.selectedItemId === undefined ? command?.token : undefined]);
  const restricted = source.status === 'bound' ? source.config.calendarId : null;
  const calendarId = restricted ?? visibleCalendar;
  const calendars = snapshot?.calendars ?? [];
  const missing = calendarId !== null && !calendars.some((calendar) => calendar.id === calendarId);
  const scoped = missing
    ? []
    : projection.items.filter((event) => calendarId === null || event.calendarId === calendarId);
  const events = scoped.filter(
    (event) =>
      event.title.toLowerCase().includes(query.toLowerCase()) &&
      (range === 'day'
        ? eventsOnDate([event], date, config.timeZone).length > 0
        : event.allDay
          ? event.end > today
          : new Date(event.end) > now),
  );
  const link = (fresh = false) => ({
    token: !fresh && command?.token ? command.token : crypto.randomUUID(),
    ...(source.status === 'bound' ? { sourceInstanceId: source.sourceInstanceId } : {}),
  });
  function pickDay(day: string) {
    setDate(day);
    setRange('day');
    act(openCalendarBrowse('day', day, calendarId, link(), prepareNavigation));
  }
  function chooseCalendar(value: string) {
    const next = value === '__all__' ? null : value;
    setVisibleCalendar(next);
    if (command) act(openCalendarBrowse(wantedView, date, next, link(), prepareNavigation));
  }
  function showCalendar(calendar: LocalCalendar | null) {
    setCalendarDialog({ sequence: ++sequence.current, context, calendar, open: true });
  }
  if (!snapshot) return null;
  return (
    <div className="calendar-sidebar">
      {source.status === 'invalid' ? (
        <Empty
          icon={<CalendarDays size={26} />}
          title={
            source.reason === 'calendar'
              ? t('此日历已被删除', 'This calendar was deleted')
              : t('来源组件已失效', 'The source widget is unavailable')
          }
        />
      ) : (
        <>
          <div className="calendar-sidebar-actions">
            <Button
              variant="outline"
              size="sm"
              onClick={() => {
                setDate(today);
                setRange('day');
                act(openCalendarBrowse(wantedView, today, calendarId, link(), prepareNavigation));
              }}
            >
              {t('今天', 'Today')}
            </Button>
            <Button
              variant="ghost"
              size="sm"
              onClick={() =>
                act(openCalendarBrowse(wantedView, date, calendarId, link(), prepareNavigation))
              }
            >
              {t('打开日历', 'Open calendar')}
            </Button>
            <Button
              variant="ghost"
              size="icon-sm"
              disabled={!calendars.length || missing}
              aria-label={t('新建日程', 'New event')}
              onClick={() =>
                act(
                  openCalendarWorkspace(
                    draftItemId(date, undefined, calendarId, wantedView),
                    link(true),
                    prepareNavigation,
                  ),
                )
              }
            >
              <Plus size={16} />
            </Button>
          </div>
          <section className="calendar-sidebar-calendars">
            <div className="calendar-sidebar-section-heading">
              <Button
                variant="ghost"
                size="xs"
                aria-expanded={expanded}
                onClick={() => setExpanded((value) => !value)}
              >
                <ChevronDown size={13} />
                {t('日历', 'Calendars')}
              </Button>
              {!restricted && (
                <Button
                  variant="ghost"
                  size="icon-xs"
                  aria-label={t('新建日历', 'New calendar')}
                  onClick={() => showCalendar(null)}
                >
                  <Plus size={14} />
                </Button>
              )}
            </div>
            {expanded && (
              <RadioGroup
                value={calendarId ?? '__all__'}
                onValueChange={(value) => {
                  if (!restricted && typeof value === 'string') chooseCalendar(value);
                }}
                className="calendar-sidebar-calendar-list"
                aria-label={t('显示日历范围', 'Visible calendars')}
              >
                {!restricted && (
                  <div className="calendar-sidebar-calendar">
                    <RadioGroupItem id="calendar-visible-all" value="__all__" />
                    <Label htmlFor="calendar-visible-all">{t('全部日历', 'All calendars')}</Label>
                  </div>
                )}
                {calendars
                  .filter((calendar) => !restricted || calendar.id === restricted)
                  .map((calendar) => (
                    <div className="calendar-sidebar-calendar" key={calendar.id}>
                      <RadioGroupItem id={'calendar-visible-' + calendar.id} value={calendar.id} />
                      <Label htmlFor={'calendar-visible-' + calendar.id}>
                        <span
                          className="calendar-color-dot"
                          style={{ background: calendar.color }}
                        />
                        <span>{calendar.title}</span>
                      </Label>
                      <div className="calendar-sidebar-calendar-actions">
                        <Button
                          variant="ghost"
                          size="icon-xs"
                          aria-label={t('编辑日历 ' + calendar.title, 'Edit ' + calendar.title)}
                          onClick={() => showCalendar(calendar)}
                        >
                          <Pencil size={12} />
                        </Button>
                        <Button
                          variant="ghost"
                          size="icon-xs"
                          aria-label={t('删除日历 ' + calendar.title, 'Delete ' + calendar.title)}
                          onClick={() =>
                            setDeletion({
                              sequence: ++sequence.current,
                              target: { kind: 'calendar', id: calendar.id, title: calendar.title },
                              open: true,
                            })
                          }
                        >
                          <Trash2 size={12} />
                        </Button>
                      </div>
                    </div>
                  ))}
              </RadioGroup>
            )}
          </section>
          <div className="calendar-sidebar-date">
            <Label htmlFor="calendar-selected-date">{t('日期', 'Date')}</Label>
            <Input
              id="calendar-selected-date"
              type="date"
              value={date}
              onChange={(event) => {
                if (isCalendarDate(event.target.value)) pickDay(event.target.value);
              }}
            />
          </div>
          <div className="calendar-sidebar-agenda-heading">
            <strong>{t('日程', 'Events')}</strong>
            <NativeSelect
              size="sm"
              value={range}
              aria-label={t('议程范围', 'Agenda range')}
              onChange={(event) => setRange(event.target.value)}
            >
              <NativeSelectOption value="day">{t('当天', 'Day')}</NativeSelectOption>
              <NativeSelectOption value="upcoming">{t('近期', 'Upcoming')}</NativeSelectOption>
            </NativeSelect>
          </div>
          <Input
            aria-label={t('搜索日程', 'Search events')}
            placeholder={t('搜索日程', 'Search events')}
            value={query}
            onChange={(event) => setQuery(event.target.value)}
          />
          {missing ? (
            <Empty title={t('所选日历已删除，请重新选择', 'Choose an available calendar')} />
          ) : (
            <div className="calendar-sidebar-agenda">
              {(['all', 'timed'] as const).map((kind) => {
                const rows = events
                  .filter((event) => event.allDay === (kind === 'all'))
                  .slice(0, 100);
                return (
                  rows.length > 0 && (
                    <section key={kind}>
                      <h3>{kind === 'all' ? t('全天', 'All day') : t('日程', 'Events')}</h3>
                      {rows.map((event) => (
                        <EventRow
                          key={event.id}
                          event={event}
                          zone={config.timeZone}
                          language={snapshot.settings.language}
                          selected={selectedEvent?.id === event.id}
                          color={
                            calendars.find((calendar) => calendar.id === event.calendarId)?.color
                          }
                          open={() =>
                            act(openCalendarWorkspace(event.id, link(), prepareNavigation))
                          }
                        />
                      ))}
                    </section>
                  )
                );
              })}
            </div>
          )}
          {projection.status === 'loading' && (
            <p className="calendar-empty" role="status">
              {t('正在读取日程…', 'Loading events…')}
            </p>
          )}
          {(projection.status === 'error' || projection.status === 'unavailable') && (
            <div role="status">
              <p>{t('暂时无法读取日程。', 'Events are temporarily unavailable.')}</p>
              <Button variant="ghost" onClick={projection.retry}>
                {t('重试', 'Retry')}
              </Button>
            </div>
          )}
          {projection.status === 'ready' && !events.length && !missing && (
            <p className="calendar-empty">{t('此范围内没有日程。', 'No events in this range.')}</p>
          )}
        </>
      )}
      {calendarDialog && (
        <CalendarDialog
          key={calendarDialog.sequence}
          calendar={calendarDialog.calendar}
          open={calendarDialog.open}
          close={() =>
            setCalendarDialog((current) =>
              current?.sequence === calendarDialog.sequence ? { ...current, open: false } : current,
            )
          }
          complete={(open) => {
            if (!open)
              setCalendarDialog((current) =>
                current?.sequence === calendarDialog.sequence && !current.open ? null : current,
              );
          }}
          saved={(saved) => {
            if (contextRef.current === calendarDialog.context) setVisibleCalendar(saved.id);
          }}
        />
      )}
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
          deleted={() => {}}
        />
      )}
    </div>
  );
}
export default createReactView(
  {
    id: 'calendar',
    get title() {
      return translate('日程月历', 'Calendar');
    },
    icon: 'calendar-days',
  },
  CalendarSidebar,
);

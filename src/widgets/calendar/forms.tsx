import { useEffect, useId, useRef, useState } from 'react';
import { useForm } from '@tanstack/react-form';
import { Trash2 } from 'lucide-react';
import { Button } from '../../components/ui/button';
import { Checkbox } from '../../components/ui/checkbox';
import { Input } from '../../components/ui/input';
import { Textarea } from '../../components/ui/textarea';
import { Label } from '../../components/ui/label';
import { NativeSelect, NativeSelectOption } from '../../components/ui/native-select';
import { Modal } from '../../ui/primitives';
import { repository, useT } from '../../ui/store';
import type { Calendar as LocalCalendar, CalendarEvent } from '../../data/types';
import {
  addDateDays,
  calendarDate,
  instantChoice,
  isCalendarDate,
  wallTimeAt,
  wallTimeCandidates,
  wallTimeToUTC,
} from './dates';
import { defaultDraftRange } from './views';
export type DeleteTarget = { kind: 'calendar' | 'event'; id: string; title: string };
export function EventForm({
  event,
  deleted = false,
  unavailable = false,
  calendars,
  initialCalendarId,
  initialDay,
  initialTime,
  onSaved,
  onCancel,
  onDelete,
}: {
  event?: CalendarEvent;
  deleted?: boolean;
  unavailable?: boolean;
  calendars: readonly LocalCalendar[];
  initialCalendarId: string | null;
  initialDay: string;
  initialTime?: string;
  onSaved: (event: CalendarEvent) => void;
  onCancel: () => void;
  onDelete?: () => void;
}) {
  const t = useT();
  const id = useId();
  const alive = useRef(true);
  const revision = useRef(event?.revision ?? 0);
  const original = useRef(event).current;
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);
  const [initial] = useState(() => {
    const zone = 'local';
    const draft = defaultDraftRange(initialDay, new Date(), zone, initialTime);
    const startDay = event
      ? event.allDay
        ? event.start
        : calendarDate(new Date(event.start), zone)
      : initialDay;
    const lastDay = event
      ? event.allDay
        ? addDateDays(event.end, -1)
        : calendarDate(new Date(new Date(event.end).getTime() - 1), zone)
      : initialDay;
    return {
      calendarId: event?.calendarId ?? initialCalendarId ?? '',
      title: event?.title ?? '',
      description: event?.description ?? '',
      allDay: event?.allDay ?? draft.allDay,
      timeZone: zone,
      startDate: startDay,
      endDate: lastDay,
      startTime: event && !event.allDay ? wallTimeAt(new Date(event.start), zone) : draft.startTime,
      endTime: event && !event.allDay ? wallTimeAt(new Date(event.end), zone) : draft.endTime,
      startChoice:
        event && !event.allDay
          ? instantChoice(event.start, zone)
          : ('reject' as 'reject' | 'earlier' | 'later'),
      endChoice:
        event && !event.allDay
          ? instantChoice(event.end, zone)
          : ('reject' as 'reject' | 'earlier' | 'later'),
    };
  });
  const [error, setError] = useState('');
  const [saved, setSaved] = useState(false);
  const form = useForm({
    defaultValues: initial,
    onSubmit: async ({ value }) => {
      if (deleted || unavailable) return;
      setError('');
      setSaved(false);
      try {
        const start = value.allDay
          ? value.startDate
          : original &&
              !original.allDay &&
              value.timeZone === initial.timeZone &&
              value.startTime === initial.startTime &&
              value.startChoice === initial.startChoice
            ? original.start
            : wallTimeToUTC(value.startTime, value.timeZone, value.startChoice);
        const end = value.allDay
          ? addDateDays(value.endDate, 1)
          : original &&
              !original.allDay &&
              value.timeZone === initial.timeZone &&
              value.endTime === initial.endTime &&
              value.endChoice === initial.endChoice
            ? original.end
            : wallTimeToUTC(value.endTime, value.timeZone, value.endChoice);
        if (
          value.allDay ? !isCalendarDate(start) || end <= start : new Date(end) <= new Date(start)
        )
          throw new Error(t('结束时间必须晚于开始时间。', 'The end must be later than the start.'));
        const input = {
          title: value.title.trim(),
          description: value.description,
          allDay: value.allDay,
          start,
          end,
          timeZone: value.timeZone,
        };
        const result = event
          ? await repository.updateCalendarEvent(event.id, input, revision.current)
          : await repository.createCalendarEvent(value.calendarId, input);
        if (!alive.current) return;
        revision.current = result.revision;
        setSaved(true);
        onSaved(result);
      } catch (reason) {
        if (!alive.current) return;
        const conflict =
          !!reason &&
          typeof reason === 'object' &&
          'code' in reason &&
          reason.code === 'CALENDAR_REVISION';
        setError(
          conflict
            ? t(
                '此日程已在其他页面更新，输入已保留。请关闭并重新打开后编辑。',
                'This event changed elsewhere. Your input is kept; close and reopen it before editing again.',
              )
            : reason instanceof Error
              ? reason.message
              : String(reason),
        );
      }
    },
  });
  const changed = !!event && event.revision > revision.current;
  return (
    <form
      className="calendar-form"
      noValidate
      onSubmit={(submit) => {
        submit.preventDefault();
        if (!form.state.isSubmitting) void form.handleSubmit();
      }}
    >
      <h2>{event ? t('编辑日程', 'Edit event') : t('新建日程', 'New event')}</h2>
      {deleted && (
        <p className="calendar-error" role="alert">
          {t(
            '此日程已被删除，输入仍保留供复制。',
            'This event was deleted. Your input is kept for copying.',
          )}
        </p>
      )}
      {changed && !deleted && (
        <p className="calendar-conflict" role="status">
          {t(
            '其他页面更新了此日程。当前输入不会被覆盖，重新打开可读取最新版本。',
            'This event changed in another page. Your input is kept; reopen it to load the latest version.',
          )}
        </p>
      )}
      <form.Subscribe
        selector={(state) =>
          [
            state.isSubmitting,
            state.values.allDay,
            state.values.timeZone,
            state.values.startTime,
            state.values.endTime,
            state.values.calendarId,
          ] as const
        }
      >
        {([busy, allDay, zone, startTime, endTime, chosen]) => {
          const missing = !calendars.some((calendar) => calendar.id === chosen);
          const readOnly = deleted || unavailable || missing;
          const ambiguous = (value: string) => {
            try {
              return wallTimeCandidates(value, zone).length > 1;
            } catch {
              return false;
            }
          };
          return (
            <>
              <form.Field
                name="calendarId"
                validators={{
                  onChange: ({ value }) =>
                    !calendars.some((calendar) => calendar.id === value)
                      ? t('请选择可用的日历。', 'Choose an available calendar.')
                      : undefined,
                }}
              >
                {(field) => (
                  <div className="field">
                    <Label htmlFor={`${id}-calendar`}>{t('所属日历', 'Calendar')}</Label>
                    <NativeSelect
                      className="w-full"
                      id={`${id}-calendar`}
                      value={field.state.value}
                      disabled={busy || !!event || unavailable}
                      onChange={(change) => field.handleChange(change.target.value)}
                      onBlur={field.handleBlur}
                    >
                      <NativeSelectOption value="">
                        {t('选择目标日历', 'Choose a destination calendar')}
                      </NativeSelectOption>
                      {field.state.value && missing && (
                        <NativeSelectOption value={field.state.value} disabled>
                          {t('来源日历不可用', 'Source calendar unavailable')}
                        </NativeSelectOption>
                      )}
                      {calendars.map((calendar) => (
                        <NativeSelectOption key={calendar.id} value={calendar.id}>
                          {calendar.title}
                        </NativeSelectOption>
                      ))}
                    </NativeSelect>
                    {!!field.state.meta.errors.length && (
                      <p className="calendar-error" role="alert">
                        {field.state.meta.errors.join(' ')}
                      </p>
                    )}
                  </div>
                )}
              </form.Field>
              <form.Field
                name="title"
                validators={{
                  onChange: ({ value }) =>
                    !value.trim() || value.length > 500 || /[\r\n]/.test(value)
                      ? t(
                          '请输入单行标题，最多 500 个字符。',
                          'Enter a single-line title with at most 500 characters.',
                        )
                      : undefined,
                }}
              >
                {(field) => (
                  <div className="field">
                    <Label htmlFor={`${id}-title`}>{t('日程标题', 'Event title')}</Label>
                    <Input
                      id={`${id}-title`}
                      value={field.state.value}
                      maxLength={500}
                      autoFocus
                      readOnly={readOnly}
                      disabled={busy}
                      onChange={(change) => {
                        field.handleChange(change.target.value);
                        setSaved(false);
                      }}
                      onBlur={field.handleBlur}
                      aria-invalid={!!field.state.meta.errors.length}
                    />
                    {!!field.state.meta.errors.length && (
                      <p className="calendar-error" role="alert">
                        {field.state.meta.errors.join(' ')}
                      </p>
                    )}
                  </div>
                )}
              </form.Field>
              <form.Field name="description">
                {(field) => (
                  <div className="field">
                    <Label htmlFor={`${id}-description`}>{t('描述', 'Description')}</Label>
                    <Textarea
                      id={`${id}-description`}
                      value={field.state.value}
                      maxLength={10000}
                      readOnly={readOnly}
                      disabled={busy}
                      onChange={(change) => {
                        field.handleChange(change.target.value);
                        setSaved(false);
                      }}
                      onBlur={field.handleBlur}
                    />
                  </div>
                )}
              </form.Field>
              <form.Field name="allDay">
                {(field) => (
                  <div className="calendar-all-day">
                    <Checkbox
                      id={`${id}-all-day`}
                      checked={field.state.value}
                      disabled={busy || readOnly}
                      onCheckedChange={(checked) => {
                        field.handleChange(checked === true);
                        setSaved(false);
                      }}
                    />
                    <Label htmlFor={`${id}-all-day`}>{t('全天日程', 'All-day event')}</Label>
                  </div>
                )}
              </form.Field>
              <div className="calendar-form-grid">
                {(['start', 'end'] as const).map((kind) => (
                  <form.Field
                    key={`${kind}:${allDay}`}
                    name={
                      allDay
                        ? kind === 'start'
                          ? 'startDate'
                          : 'endDate'
                        : kind === 'start'
                          ? 'startTime'
                          : 'endTime'
                    }
                  >
                    {(field) => (
                      <div className="field">
                        <Label htmlFor={`${id}-${kind}`}>
                          {kind === 'start'
                            ? t('开始', 'Start')
                            : allDay
                              ? t('结束日期（包含当天）', 'Last day (inclusive)')
                              : t('结束', 'End')}
                        </Label>
                        <Input
                          id={`${id}-${kind}`}
                          type={allDay ? 'date' : 'datetime-local'}
                          value={field.state.value}
                          readOnly={readOnly}
                          disabled={busy}
                          onChange={(change) => {
                            field.handleChange(change.target.value);
                            if (!allDay)
                              form.setFieldValue(
                                kind === 'start' ? 'startChoice' : 'endChoice',
                                'reject',
                              );
                            setSaved(false);
                          }}
                          onBlur={field.handleBlur}
                        />
                      </div>
                    )}
                  </form.Field>
                ))}
              </div>
              {!allDay &&
                (['start', 'end'] as const).map(
                  (kind) =>
                    ambiguous(kind === 'start' ? startTime : endTime) && (
                      <form.Field key={kind} name={kind === 'start' ? 'startChoice' : 'endChoice'}>
                        {(field) => (
                          <div className="field">
                            <Label htmlFor={`${id}-${kind}-choice`}>
                              {kind === 'start'
                                ? t('开始时刻重复，请选择', 'Start time occurs twice')
                                : t('结束时刻重复，请选择', 'End time occurs twice')}
                            </Label>
                            <NativeSelect
                              className="w-full"
                              id={`${id}-${kind}-choice`}
                              value={field.state.value}
                              disabled={busy || readOnly}
                              onChange={(change) =>
                                field.handleChange(
                                  change.target.value as 'reject' | 'earlier' | 'later',
                                )
                              }
                            >
                              <NativeSelectOption value="reject">
                                {t('请选择较早或较晚', 'Choose earlier or later')}
                              </NativeSelectOption>
                              <NativeSelectOption value="earlier">
                                {t('较早的时刻', 'Earlier occurrence')}
                              </NativeSelectOption>
                              <NativeSelectOption value="later">
                                {t('较晚的时刻', 'Later occurrence')}
                              </NativeSelectOption>
                            </NativeSelect>
                          </div>
                        )}
                      </form.Field>
                    ),
                )}
              {!allDay && (
                <p className="calendar-empty">
                  {t('时间使用设备本地时间。', 'Times use your device’s local time.')}
                </p>
              )}
              {error && (
                <p className="calendar-error" role="alert">
                  {error}
                </p>
              )}
              {saved && (
                <p className="calendar-empty" role="status">
                  {t('已保存', 'Saved')}
                </p>
              )}
              <div className="calendar-form-actions">
                {onDelete && (
                  <Button
                    type="button"
                    variant="destructive"
                    disabled={busy || readOnly}
                    onClick={onDelete}
                  >
                    <Trash2 size={15} />
                    {t('删除日程', 'Delete event')}
                  </Button>
                )}
                <Button type="button" variant="outline" disabled={busy} onClick={onCancel}>
                  {t('取消', 'Cancel')}
                </Button>
                <Button type="submit" disabled={busy || readOnly}>
                  {busy ? t('保存中…', 'Saving…') : t('保存日程', 'Save event')}
                </Button>
              </div>
            </>
          );
        }}
      </form.Subscribe>
    </form>
  );
}

export function CalendarDialog({
  calendar,
  open,
  close,
  complete,
  saved,
}: {
  calendar: LocalCalendar | null;
  open: boolean;
  close: () => void;
  complete: (open: boolean) => void;
  saved: (calendar: LocalCalendar) => void;
}) {
  const t = useT();
  const id = useId();
  const [title, setTitle] = useState(calendar?.title ?? '');
  const [color, setColor] = useState(calendar?.color ?? '#FF6A4D');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const pending = useRef(false);
  return (
    <Modal
      open={open}
      onOpenChange={(next) => {
        if (!next && !pending.current) close();
      }}
      onOpenChangeComplete={complete}
      title={calendar ? t('编辑日历', 'Edit calendar') : t('新建日历', 'New calendar')}
    >
      <form
        className="calendar-form"
        noValidate
        onSubmit={(submit) => {
          submit.preventDefault();
          if (!open || pending.current) return;
          if (!title.trim() || title.trim().length > 80) {
            setError(t('请输入 1–80 个字符的名称。', 'Enter a name with 1–80 characters.'));
            return;
          }
          pending.current = true;
          setBusy(true);
          setError('');
          void (
            calendar
              ? repository.updateCalendar(calendar.id, { title: title.trim(), color })
              : repository.createCalendar(title.trim(), color)
          )
            .then((result) => {
              saved(result);
              close();
            })
            .catch((reason) => setError(reason instanceof Error ? reason.message : String(reason)))
            .finally(() => {
              pending.current = false;
              setBusy(false);
            });
        }}
      >
        <div className="field">
          <Label htmlFor={`${id}-title`}>{t('日历名称', 'Calendar name')}</Label>
          <Input
            id={`${id}-title`}
            value={title}
            maxLength={80}
            autoFocus
            disabled={busy}
            onChange={(change) => setTitle(change.target.value)}
          />
        </div>
        <div className="field">
          <Label htmlFor={`${id}-color`}>{t('颜色', 'Color')}</Label>
          <Input
            className="calendar-color-input"
            type="color"
            id={`${id}-color`}
            value={color}
            disabled={busy}
            onChange={(change) => setColor(change.target.value)}
          />
        </div>
        {error && (
          <p className="calendar-error" role="alert">
            {error}
          </p>
        )}
        <div className="dialog-actions">
          <Button type="button" variant="outline" disabled={busy} onClick={close}>
            {t('取消', 'Cancel')}
          </Button>
          <Button type="submit" disabled={busy || !title.trim()}>
            {busy ? t('保存中…', 'Saving…') : t('保存', 'Save')}
          </Button>
        </div>
      </form>
    </Modal>
  );
}
export function DeleteDialog({
  target,
  open,
  close,
  complete,
  deleted,
}: {
  target: DeleteTarget;
  open: boolean;
  close: () => void;
  complete: (open: boolean) => void;
  deleted: () => void;
}) {
  const t = useT();
  const pending = useRef(false);
  const alive = useRef(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);
  return (
    <Modal
      open={open}
      onOpenChange={(next) => {
        if (!next && !pending.current) close();
      }}
      onOpenChangeComplete={complete}
      title={t(`删除「${target.title}」？`, `Delete “${target.title}”?`)}
      description={
        target.kind === 'calendar'
          ? t(
              '此日历及其中全部日程都会被删除。',
              'This calendar and all its events will be deleted.',
            )
          : t('删除后无法恢复此日程。', 'This event cannot be restored after deletion.')
      }
    >
      {error && (
        <p className="calendar-error" role="alert">
          {error}
        </p>
      )}
      <div className="dialog-actions">
        <Button type="button" variant="outline" disabled={busy} onClick={close}>
          {t('取消', 'Cancel')}
        </Button>
        <Button
          type="button"
          variant="destructive"
          disabled={busy}
          onClick={() => {
            if (!open || pending.current) return;
            pending.current = true;
            setBusy(true);
            setError('');
            void (
              target.kind === 'calendar'
                ? repository.deleteCalendar(target.id)
                : repository.deleteCalendarEvent(target.id)
            )
              .then(() => {
                if (alive.current) {
                  deleted();
                  close();
                }
              })
              .catch((reason) =>
                setError(reason instanceof Error ? reason.message : String(reason)),
              )
              .finally(() => {
                pending.current = false;
                setBusy(false);
              });
          }}
        >
          {busy ? t('删除中…', 'Deleting…') : t('删除', 'Delete')}
        </Button>
      </div>
    </Modal>
  );
}

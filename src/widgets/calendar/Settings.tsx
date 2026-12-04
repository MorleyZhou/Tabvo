import { useId, useState } from 'react';
import { useForm } from '@tanstack/react-form';
import { Button } from '../../components/ui/button';
import { Label } from '../../components/ui/label';
import { NativeSelect, NativeSelectOption } from '../../components/ui/native-select';
import type { WidgetSettingsProps } from '../../widget-system/contract';
import { useTabvo, useT } from '../../ui/store';
import { parseCalendarConfig, type CalendarConfig } from './config';
import './styles.css';
export function CalendarSettings({ value, onSave, onCancel }: WidgetSettingsProps<CalendarConfig>) {
  const { snapshot } = useTabvo();
  const t = useT();
  const id = useId();
  const [initial] = useState(() => ({ ...value, calendarId: value.calendarId ?? '' }));
  const [error, setError] = useState('');
  const form = useForm({
    defaultValues: initial,
    onSubmit: async ({ value }) => {
      setError('');
      try {
        await onSave(parseCalendarConfig({ ...value, calendarId: value.calendarId || null }));
      } catch (reason) {
        setError(reason instanceof Error ? reason.message : String(reason));
      }
    },
  });
  return (
    <form
      className="calendar-form"
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        if (!form.state.isSubmitting) void form.handleSubmit();
      }}
    >
      <form.Subscribe selector={(state) => state.isSubmitting}>
        {(busy) => (
          <>
            <form.Field
              name="calendarId"
              validators={{
                onChange: ({ value }) =>
                  value && !snapshot?.calendars.some((calendar) => calendar.id === value)
                    ? t('请选择可用的日历。', 'Choose an available calendar.')
                    : undefined,
              }}
            >
              {(field) => (
                <div className="field">
                  <Label htmlFor={`${id}-calendar`}>{t('显示日历', 'Calendar')}</Label>
                  <NativeSelect
                    className="w-full"
                    id={`${id}-calendar`}
                    value={field.state.value}
                    disabled={busy}
                    onChange={(event) => field.handleChange(event.target.value)}
                    onBlur={field.handleBlur}
                  >
                    <NativeSelectOption value="">
                      {t('全部日历', 'All calendars')}
                    </NativeSelectOption>
                    {field.state.value &&
                      !snapshot?.calendars.some(
                        (calendar) => calendar.id === field.state.value,
                      ) && (
                        <NativeSelectOption value={field.state.value} disabled>
                          {t('已删除的日历', 'Deleted calendar')}
                        </NativeSelectOption>
                      )}
                    {snapshot?.calendars.map((calendar) => (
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
            <form.Field name="view">
              {(field) => (
                <div className="field">
                  <Label htmlFor={`${id}-view`}>{t('默认打开视图', 'Default calendar view')}</Label>
                  <NativeSelect
                    className="w-full"
                    id={`${id}-view`}
                    value={field.state.value}
                    disabled={busy}
                    onChange={(event) =>
                      field.handleChange(event.target.value as CalendarConfig['view'])
                    }
                    onBlur={field.handleBlur}
                  >
                    <NativeSelectOption value="month">{t('月历', 'Month')}</NativeSelectOption>
                    <NativeSelectOption value="day">{t('日', 'Day')}</NativeSelectOption>
                    <NativeSelectOption value="week">{t('周', 'Week')}</NativeSelectOption>
                    <NativeSelectOption value="agenda">
                      {t('近期日程', 'Agenda')}
                    </NativeSelectOption>
                  </NativeSelect>
                </div>
              )}
            </form.Field>
            {error && (
              <p className="calendar-error" role="alert">
                {error}
              </p>
            )}
            <div className="dialog-actions">
              <Button type="button" variant="outline" disabled={busy} onClick={onCancel}>
                {t('取消', 'Cancel')}
              </Button>
              <Button type="submit" disabled={busy}>
                {busy ? t('保存中…', 'Saving…') : t('保存', 'Save')}
              </Button>
            </div>
          </>
        )}
      </form.Subscribe>
    </form>
  );
}

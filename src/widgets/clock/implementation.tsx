import { useEffect, useId, useMemo, useState } from 'react';
import { useForm } from '@tanstack/react-form';
import { Button } from '../../components/ui/button';
import { Input } from '../../components/ui/input';
import { Label } from '../../components/ui/label';
import { NativeSelect, NativeSelectOption } from '../../components/ui/native-select';
import type {
  WidgetHostContext,
  WidgetPreviewProps,
  WidgetSettingsProps,
  WidgetViewProps,
} from '../../widget-system/contract';
import { useT } from '../../ui/store';
import { parseClockConfig, type ClockConfig } from './config';
import { getClockDisplay } from './format';
import './styles.css';

function useInstant(active: boolean, signal?: AbortSignal) {
  const [instant, setInstant] = useState(() => new Date());
  useEffect(() => {
    if (!active || signal?.aborted) return;
    setInstant(new Date());
    const timer = setInterval(() => setInstant(new Date()), 1000);
    const stop = () => clearInterval(timer);
    signal?.addEventListener('abort', stop, { once: true });
    return () => {
      stop();
      signal?.removeEventListener('abort', stop);
    };
  }, [active, signal]);
  return instant;
}

function ClockFace({
  instant,
  config,
  detailed,
  language,
  preview = false,
}: {
  instant: Date;
  config: Readonly<ClockConfig>;
  detailed: boolean;
  language: WidgetHostContext<ClockConfig>['language'];
  preview?: boolean;
}) {
  const display = getClockDisplay(instant, config, language, detailed);
  return (
    <section
      className={`tabvo-clock${preview ? ' tabvo-clock-preview' : ''}`}
      data-display={detailed ? 'detail' : 'digital'}
      aria-label={config.label || (language === 'en' ? 'Date and time' : '日期时间')}
    >
      {(config.label || detailed) && (
        <div className="tabvo-clock-heading">
          <span>{config.label || display.zoneLabel}</span>
          {detailed && <small>{display.zoneName}</small>}
        </div>
      )}
      <div className="tabvo-clock-time">
        <time dateTime={instant.toISOString()}>{display.time}</time>
        {display.dayPeriod && <span className="tabvo-clock-period">{display.dayPeriod}</span>}
      </div>
      <p className="tabvo-clock-date">
        {display.date}
        <span> · </span>
        {display.weekday}
      </p>
    </section>
  );
}

export function View({ instance, preset, ctx }: WidgetViewProps<ClockConfig>) {
  const instant = useInstant(ctx.visibility === 'active', ctx.signal);
  return (
    <ClockFace
      instant={instant}
      config={instance.config}
      detailed={preset.id === 'detail-4x1'}
      language={ctx.language}
    />
  );
}

export function Preview({ instance, preset, language }: WidgetPreviewProps<ClockConfig>) {
  const instant = useInstant(true);
  return (
    <ClockFace
      instant={instant}
      config={instance.config}
      detailed={preset.id === 'detail-4x1'}
      language={language}
      preview
    />
  );
}

export function Settings({ value, onSave, onCancel }: WidgetSettingsProps<ClockConfig>) {
  const t = useT();
  const id = useId();
  const [initial] = useState(() => ({ ...value }));
  const [error, setError] = useState('');
  const form = useForm({
    defaultValues: initial,
    onSubmit: async ({ value }) => {
      setError('');
      try {
        await onSave(parseClockConfig(value));
      } catch (failure) {
        setError(
          failure instanceof Error
            ? failure.message
            : t('保存失败，请重试。', 'Could not save. Please try again.'),
        );
      }
    },
  });
  const zones = useMemo(() => {
    const available =
      typeof Intl.supportedValuesOf === 'function'
        ? Intl.supportedValuesOf('timeZone')
        : ['Asia/Shanghai', 'Asia/Tokyo', 'Europe/London', 'America/New_York'];
    return [
      ...new Set(['UTC', value.timeZone, ...available].filter((zone) => zone !== 'local')),
    ].sort();
  }, [value.timeZone]);
  return (
    <form
      className="tabvo-clock-settings"
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        if (!form.state.isSubmitting) void form.handleSubmit();
      }}
    >
      <form.Subscribe selector={(state) => state.isSubmitting}>
        {(saving) => (
          <>
            <form.Field
              name="label"
              validators={{
                onChange: ({ value }) =>
                  value.length > 80
                    ? t('名称最多 80 个字符。', 'Use at most 80 characters.')
                    : undefined,
              }}
            >
              {(field) => (
                <div className="field">
                  <Label htmlFor={`${id}-label`}>{t('名称', 'Label')}</Label>
                  <Input
                    id={`${id}-label`}
                    value={field.state.value}
                    maxLength={80}
                    placeholder={t('例如：上海', 'For example: Shanghai')}
                    onBlur={field.handleBlur}
                    onChange={(event) => field.handleChange(event.target.value)}
                    disabled={saving}
                    aria-invalid={field.state.meta.errors.length > 0}
                    aria-describedby={
                      field.state.meta.errors.length ? `${id}-label-error` : undefined
                    }
                  />
                  {!!field.state.meta.errors.length && (
                    <p id={`${id}-label-error`} className="tabvo-clock-settings-error" role="alert">
                      {field.state.meta.errors.join(' ')}
                    </p>
                  )}
                </div>
              )}
            </form.Field>
            <form.Field
              name="timeZone"
              validators={{
                onChange: ({ value }) => {
                  try {
                    parseClockConfig({ ...initial, timeZone: value });
                  } catch {
                    return t('请选择有效的时区。', 'Choose a valid time zone.');
                  }
                  return undefined;
                },
              }}
            >
              {(field) => (
                <div className="field">
                  <Label htmlFor={`${id}-zone`}>{t('时区', 'Time zone')}</Label>
                  <NativeSelect
                    className="w-full"
                    id={`${id}-zone`}
                    value={field.state.value}
                    onBlur={field.handleBlur}
                    onChange={(event) => field.handleChange(event.target.value)}
                    disabled={saving}
                    aria-invalid={field.state.meta.errors.length > 0}
                    aria-describedby={
                      field.state.meta.errors.length ? `${id}-zone-error` : undefined
                    }
                  >
                    <NativeSelectOption value="local">
                      {t('本地（设备时区）', 'Local (device time zone)')}
                    </NativeSelectOption>
                    {zones.map((zone) => (
                      <NativeSelectOption value={zone} key={zone}>
                        {zone.replaceAll('_', ' ')}
                      </NativeSelectOption>
                    ))}
                  </NativeSelect>
                  {!!field.state.meta.errors.length && (
                    <p id={`${id}-zone-error`} className="tabvo-clock-settings-error" role="alert">
                      {field.state.meta.errors.join(' ')}
                    </p>
                  )}
                </div>
              )}
            </form.Field>
            <form.Field
              name="hourCycle"
              validators={{
                onChange: ({ value }) =>
                  ['h12', 'h23'].includes(value)
                    ? undefined
                    : t('请选择时间格式。', 'Choose a time format.'),
              }}
            >
              {(field) => (
                <div className="field">
                  <Label htmlFor={`${id}-cycle`}>{t('时间格式', 'Time format')}</Label>
                  <NativeSelect
                    className="w-full"
                    id={`${id}-cycle`}
                    value={field.state.value}
                    onBlur={field.handleBlur}
                    onChange={(event) =>
                      field.handleChange(event.target.value as ClockConfig['hourCycle'])
                    }
                    disabled={saving}
                    aria-invalid={field.state.meta.errors.length > 0}
                  >
                    <NativeSelectOption value="h23">
                      {t('24 小时制', '24-hour clock')}
                    </NativeSelectOption>
                    <NativeSelectOption value="h12">
                      {t('12 小时制', '12-hour clock')}
                    </NativeSelectOption>
                  </NativeSelect>
                  {!!field.state.meta.errors.length && (
                    <p className="tabvo-clock-settings-error" role="alert">
                      {field.state.meta.errors.join(' ')}
                    </p>
                  )}
                </div>
              )}
            </form.Field>
            {error && (
              <p className="tabvo-clock-settings-error" role="alert">
                {error}
              </p>
            )}
            <div className="tabvo-clock-settings-actions">
              <Button variant="outline" type="button" onClick={onCancel} disabled={saving}>
                {t('取消', 'Cancel')}
              </Button>
              <Button type="submit" disabled={saving}>
                {saving ? t('保存中…', 'Saving…') : t('保存', 'Save')}
              </Button>
            </div>
          </>
        )}
      </form.Subscribe>
    </form>
  );
}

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
import { useTabvo, useT } from '../../ui/store';
import { parseClockConfig, type ClockConfig } from './config';
import { getClockDisplay } from './format';
import { filterClockTimeZones, getClockTimeZoneOptions } from './timezones';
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
  size,
  language,
  preview = false,
}: {
  instant: Date;
  config: Readonly<ClockConfig>;
  size: WidgetViewProps<ClockConfig>['size'];
  language: WidgetHostContext<ClockConfig>['language'];
  preview?: boolean;
}) {
  const compact = size.id === '1x1';
  const vertical = size.id === '1x2';
  const detailed = size.id === '4x1';
  const display = getClockDisplay(instant, config, language, detailed);
  if (size.id === 'compact') {
    const showZone = config.timeZone !== 'local' || !!config.label;
    const date = new Intl.DateTimeFormat(language === 'en' ? 'en-US' : 'zh-CN', {
      timeZone: display.zoneId,
      month: 'numeric',
      day: 'numeric',
    }).format(instant);
    const description = [
      config.label,
      display.zoneLabel,
      display.zoneName,
      display.time,
      display.dayPeriod,
      display.date,
      display.weekday,
    ]
      .filter(Boolean)
      .join(' · ');
    return (
      <section
        className={`tabvo-clock tabvo-clock-compact${preview ? ' tabvo-clock-preview' : ''}`}
        data-size={size.id}
        aria-label={description}
        title={description}
      >
        <span className="tabvo-clock-compact-label">{config.label || display.zoneLabel}</span>
        <div className="tabvo-clock-compact-time">
          <time dateTime={instant.toISOString()}>{display.time}</time>
          {display.dayPeriod && <small>{display.dayPeriod}</small>}
        </div>
        <span className="tabvo-clock-compact-date" data-has-zone={showZone || undefined}>
          <span>{date}</span>
          {showZone && <small>{display.zoneName}</small>}
        </span>
      </section>
    );
  }
  return (
    <section
      className={`tabvo-clock${preview ? ' tabvo-clock-preview' : ''}`}
      data-display={detailed ? 'detail' : 'digital'}
      data-size={size.id}
      data-labeled={!!config.label || undefined}
      aria-label={[config.label, display.zoneLabel, display.zoneName].filter(Boolean).join(' · ')}
    >
      <div className="tabvo-clock-heading">
        {config.label && <span className="tabvo-clock-label">{config.label}</span>}
        <div className="tabvo-clock-zone" title={display.zoneId}>
          <span>{display.zoneLabel}</span>
          <small>{display.zoneName}</small>
        </div>
      </div>
      <div className="tabvo-clock-time">
        <time dateTime={instant.toISOString()} aria-label={vertical ? display.time : undefined}>
          {vertical ? (
            <>
              <span>{display.hour}</span>
              <span className="tabvo-clock-colon">:</span>
              <span>{display.minute}</span>
            </>
          ) : (
            display.time
          )}
        </time>
        {display.dayPeriod && <span className="tabvo-clock-period">{display.dayPeriod}</span>}
      </div>
      {!compact && (
        <p className="tabvo-clock-date">
          <span>{display.date}</span>
          <span className="tabvo-clock-date-separator"> · </span>
          <span>{display.weekday}</span>
        </p>
      )}
    </section>
  );
}

export function View({ instance, size, ctx }: WidgetViewProps<ClockConfig>) {
  const instant = useInstant(ctx.visibility === 'active', ctx.signal);
  return (
    <ClockFace instant={instant} config={instance.config} size={size} language={ctx.language} />
  );
}

export function Preview({ instance, size, language }: WidgetPreviewProps<ClockConfig>) {
  const [instant] = useState(() => new Date());
  return (
    <ClockFace instant={instant} config={instance.config} size={size} language={language} preview />
  );
}

export function Settings({ value, onSave, onCancel }: WidgetSettingsProps<ClockConfig>) {
  const t = useT();
  const { snapshot } = useTabvo();
  const language = snapshot?.settings.language ?? 'zh-CN';
  const id = useId();
  const [initial] = useState(() => ({ ...value }));
  const [error, setError] = useState('');
  const [zoneQuery, setZoneQuery] = useState('');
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
  const zones = useMemo(
    () => getClockTimeZoneOptions(language, value.timeZone),
    [language, value.timeZone],
  );
  const filteredZones = useMemo(() => filterClockTimeZones(zones, zoneQuery), [zones, zoneQuery]);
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
              {(field) => {
                const selected = zones.find((zone) => zone.value === field.state.value)!;
                const selectedMatches = filteredZones.some((zone) => zone.value === selected.value);
                const choices = selectedMatches ? filteredZones : [selected, ...filteredZones];
                return (
                  <div className="field">
                    <Label htmlFor={`${id}-zone`}>{t('时区', 'Time zone')}</Label>
                    <Input
                      type="search"
                      value={zoneQuery}
                      onChange={(event) => setZoneQuery(event.target.value)}
                      onKeyDown={(event) => {
                        if (event.key === 'Enter' && !event.nativeEvent.isComposing)
                          event.preventDefault();
                      }}
                      disabled={saving}
                      placeholder={t('搜索城市或时区…', 'Search cities or time zones…')}
                      aria-label={t('搜索城市或时区', 'Search cities or time zones')}
                      aria-controls={`${id}-zone`}
                    />
                    <NativeSelect
                      className="w-full"
                      id={`${id}-zone`}
                      value={field.state.value}
                      onBlur={field.handleBlur}
                      onChange={(event) => {
                        field.handleChange(event.target.value);
                        setZoneQuery('');
                      }}
                      disabled={saving}
                      aria-invalid={field.state.meta.errors.length > 0}
                      aria-describedby={
                        field.state.meta.errors.length ? `${id}-zone-error` : undefined
                      }
                    >
                      {choices.map((zone) => (
                        <NativeSelectOption value={zone.value} key={zone.value}>
                          {zone.label}
                          {!selectedMatches && zone.value === selected.value
                            ? t('（当前）', ' (current)')
                            : ''}
                        </NativeSelectOption>
                      ))}
                    </NativeSelect>
                    <p className="tabvo-clock-settings-hint" role="status">
                      {filteredZones.length
                        ? t('仅更改这个时钟的时区。', 'Changes only this clock’s time zone.')
                        : t(
                            '没有匹配的城市或时区，已保留当前选择。',
                            'No matching time zones. Your current selection is kept.',
                          )}
                    </p>
                    {!!field.state.meta.errors.length && (
                      <p
                        id={`${id}-zone-error`}
                        className="tabvo-clock-settings-error"
                        role="alert"
                      >
                        {field.state.meta.errors.join(' ')}
                      </p>
                    )}
                  </div>
                );
              }}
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

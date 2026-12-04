import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { useForm } from '@tanstack/react-form';
import { Button } from '../../components/ui/button';
import { Input } from '../../components/ui/input';
import { Label } from '../../components/ui/label';
import { NativeSelect, NativeSelectOption } from '../../components/ui/native-select';
import { useTabvo, useT } from '../../ui/store';
import { Modal } from '../../ui/primitives';
import type {
  WidgetPreviewProps,
  WidgetSettingsProps,
  WidgetViewProps,
} from '../../widget-system/contract';
import { getCountdownDays, parseCalendarDate } from './calendar';
import { parseCountdownConfig, type CountdownConfig } from './config';
import { watchCountdownTime } from './refresh';
import { getCountdownTimeZones, getCountdownZoneLabel } from './timezones';
import { CountdownSettingsSessions, type CountdownSettingsSession } from './settings-session';
import './styles.css';

function CountdownFace({
  config,
  size,
  language,
  instant,
  preview = false,
}: {
  config: Readonly<CountdownConfig>;
  size: WidgetViewProps<CountdownConfig>['size'];
  language: 'zh-CN' | 'en';
  instant: Date;
  preview?: boolean;
}) {
  const days = getCountdownDays(config.targetDate, config.timeZone, instant);
  const amount = Math.abs(days);
  const chinese = language === 'zh-CN';
  const title = config.title || (chinese ? '倒数日' : 'Countdown');
  const today = chinese ? '就是今天' : 'Today';
  const direction = days > 0 ? (chinese ? '还有' : 'In') : chinese ? '已过去' : '';
  const unit = chinese ? '天' : `${amount === 1 ? 'day' : 'days'}${days < 0 ? ' ago' : ''}`;
  const phrase = days === 0 ? today : [direction, amount, unit].filter(Boolean).join(' ');
  const zoneLabel = getCountdownZoneLabel(config.timeZone, language);
  return (
    <section
      className={`tabvo-countdown${preview ? ' tabvo-countdown-preview' : ''}`}
      data-size={size.id}
      data-state={days > 0 ? 'future' : days < 0 ? 'past' : 'today'}
      aria-label={title}
      aria-hidden={preview || undefined}
    >
      <div className="tabvo-countdown-content">
        <h2 className="tabvo-countdown-title" title={title}>
          {title}
        </h2>
        <p className="tabvo-countdown-value" aria-label={phrase}>
          {days === 0 ? (
            <strong className="tabvo-countdown-today">{today}</strong>
          ) : (
            <>
              {direction && <span className="tabvo-countdown-direction">{direction}</span>}{' '}
              <span className="tabvo-countdown-amount">
                <strong>{amount}</strong> <span>{unit}</span>
              </span>
            </>
          )}
        </p>
        <p className="tabvo-countdown-details">
          <time dateTime={config.targetDate}>{config.targetDate}</time>
          <span title={zoneLabel}>{zoneLabel}</span>
        </p>
      </div>
    </section>
  );
}

function CountdownCompactContent({
  config,
  instant,
  language,
}: {
  config: Readonly<CountdownConfig>;
  instant: Date;
  language: 'zh-CN' | 'en';
}) {
  const days = getCountdownDays(config.targetDate, config.timeZone, instant);
  return (
    <>
      <strong>
        {days === 0 ? (
          language === 'en' ? (
            'Today'
          ) : (
            '今天'
          )
        ) : (
          <>
            {days}
            <small>{language === 'en' ? 'd' : '天'}</small>
          </>
        )}
      </strong>
      <span>{config.title || (language === 'en' ? 'Countdown' : '倒数日')}</span>
    </>
  );
}
export function View({ instance, size, ctx }: WidgetViewProps<CountdownConfig>) {
  const [instant, setInstant] = useState(() => new Date());
  const [open, setOpen] = useState(false);
  const [configuring, setConfiguring] = useState<CountdownSettingsSession | null>(null);
  const [settingsSessions] = useState(() => new CountdownSettingsSessions());
  const latest = useRef({ instance, size, ctx });
  latest.current = { instance, size, ctx };
  settingsSessions.sync(instance.instanceId, size.id);
  const openState = useRef(false);
  function changeDialog(next: boolean) {
    settingsSessions.invalidate();
    openState.current = next;
    if (next) setConfiguring(null);
    setOpen(next);
  }
  function cancelSettings() {
    settingsSessions.invalidate();
    setConfiguring(null);
  }
  useEffect(
    () => () => {
      settingsSessions.invalidate();
      openState.current = false;
    },
    [settingsSessions],
  );
  const active = ctx.visibility === 'active' && !ctx.signal.aborted;
  useEffect(() => {
    if (!active) return;
    return watchCountdownTime(setInstant, ctx.signal);
  }, [active, ctx.signal]);
  useEffect(() => {
    const close = () => changeDialog(false);
    close();
    ctx.signal.addEventListener('abort', close, { once: true });
    return () => ctx.signal.removeEventListener('abort', close);
  }, [active, ctx.editing, ctx.signal, instance.instanceId, size.id]);
  const t = (zh: string, en: string) => (ctx.language === 'en' ? en : zh);
  const disabled = ctx.editing || !active;
  const canInteract = () => !ctx.editing && ctx.visibility === 'active' && !ctx.signal.aborted;
  return (
    <>
      {size.id === 'compact' ? (
        <Button
          type="button"
          variant="ghost"
          data-widget-drag-surface
          className="tabvo-countdown-compact"
          disabled={disabled}
          aria-label={
            t('打开倒数日 ', 'Open countdown ') +
            (instance.config.title || instance.config.targetDate)
          }
          title={
            instance.config.targetDate +
            ' · ' +
            getCountdownZoneLabel(instance.config.timeZone, ctx.language)
          }
          onClick={() => {
            if (canInteract()) {
              changeDialog(true);
            }
          }}
        >
          <CountdownCompactContent
            config={instance.config}
            instant={instant}
            language={ctx.language}
          />
        </Button>
      ) : (
        <CountdownFace
          config={instance.config}
          size={size}
          language={ctx.language}
          instant={instant}
        />
      )}
      <Modal
        open={open && size.id === 'compact' && active && !ctx.editing}
        onOpenChange={changeDialog}
        onOpenChangeComplete={(next) => {
          if (!next && !openState.current) setConfiguring(null);
        }}
        title={instance.config.title || t('倒数日', 'Countdown')}
      >
        {configuring ? (
          <Settings
            key={configuring.generation}
            value={configuring.value}
            onCancel={cancelSettings}
            onSave={async (next) => {
              if (await settingsSessions.save(configuring, next, () => latest.current))
                cancelSettings();
            }}
          />
        ) : (
          <div className="tabvo-countdown-dialog">
            <div className="tabvo-countdown-dialog-face">
              <CountdownFace
                config={instance.config}
                size={{ id: '1x1', columns: 2, rows: 2 }}
                language={ctx.language}
                instant={instant}
              />
            </div>
            <Button
              type="button"
              variant="outline"
              disabled={disabled}
              onClick={() => {
                if (canInteract()) setConfiguring(settingsSessions.begin(latest.current));
              }}
            >
              {t('编辑倒数日', 'Edit countdown')}
            </Button>
          </div>
        )}
      </Modal>
    </>
  );
}

/** Preview is a static render; it owns no subscriptions, timers or actions. */
export function Preview({ instance, size, language }: WidgetPreviewProps<CountdownConfig>) {
  if (size.id === 'compact')
    return (
      <div className="tabvo-countdown-compact" aria-hidden="true">
        <CountdownCompactContent
          config={instance.config}
          instant={new Date()}
          language={language}
        />
      </div>
    );
  return (
    <CountdownFace
      config={instance.config}
      size={size}
      language={language}
      instant={new Date()}
      preview
    />
  );
}

export function Settings({ value, onSave, onCancel }: WidgetSettingsProps<CountdownConfig>) {
  const t = useT();
  const { snapshot } = useTabvo();
  const language = snapshot?.settings.language ?? 'zh-CN';
  const id = useId();
  const [initial] = useState(() => ({ ...value }));
  const [error, setError] = useState('');
  const zones = useMemo(
    () => getCountdownTimeZones(value.timeZone, language),
    [value.timeZone, language],
  );
  const validateTitle = ({ value }: { value: string }) =>
    value.length > 80 || /[\u0000-\u001f\u007f]/.test(value)
      ? t('名称最多 80 个字符，不能包含换行。', 'Use at most 80 characters without line breaks.')
      : undefined;
  const validateDate = ({ value }: { value: string }) => {
    try {
      parseCalendarDate(value);
      return undefined;
    } catch {
      return t('请选择有效日期（0001–9999 年）。', 'Choose a valid date in years 0001–9999.');
    }
  };
  const validateZone = ({ value }: { value: string }) => {
    try {
      parseCountdownConfig({ ...initial, timeZone: value });
      return undefined;
    } catch {
      return t('请选择有效的时区。', 'Choose a valid time zone.');
    }
  };
  const form = useForm({
    defaultValues: initial,
    onSubmit: async ({ value }) => {
      setError('');
      try {
        await onSave(parseCountdownConfig(value));
      } catch (failure) {
        setError(
          failure instanceof Error
            ? failure.message
            : t('保存失败，请重试。', 'Could not save. Please try again.'),
        );
      }
    },
  });
  return (
    <form
      className="tabvo-countdown-settings"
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
              name="title"
              validators={{ onChange: validateTitle, onSubmit: validateTitle }}
            >
              {(field) => (
                <div className="tabvo-countdown-field">
                  <Label htmlFor={`${id}-title`}>{t('名称', 'Title')}</Label>
                  <Input
                    id={`${id}-title`}
                    value={field.state.value}
                    onChange={(event) => field.handleChange(event.target.value)}
                    onBlur={field.handleBlur}
                    maxLength={80}
                    placeholder={t('例如：下次旅行', 'For example: Next trip')}
                    disabled={saving}
                    aria-invalid={field.state.meta.errors.length > 0}
                    aria-describedby={
                      field.state.meta.errors.length ? `${id}-title-error` : undefined
                    }
                  />
                  {!!field.state.meta.errors.length && (
                    <p className="tabvo-countdown-error" id={`${id}-title-error`} role="alert">
                      {field.state.meta.errors.join(' ')}
                    </p>
                  )}
                </div>
              )}
            </form.Field>
            <form.Field
              name="targetDate"
              validators={{ onChange: validateDate, onSubmit: validateDate }}
            >
              {(field) => (
                <div className="tabvo-countdown-field">
                  <Label htmlFor={`${id}-date`}>{t('目标日期', 'Target date')}</Label>
                  <Input
                    id={`${id}-date`}
                    type="date"
                    min="0001-01-01"
                    max="9999-12-31"
                    required
                    value={field.state.value}
                    onChange={(event) => field.handleChange(event.target.value)}
                    onBlur={field.handleBlur}
                    disabled={saving}
                    aria-invalid={field.state.meta.errors.length > 0}
                    aria-describedby={
                      field.state.meta.errors.length ? `${id}-date-error` : undefined
                    }
                  />
                  {!!field.state.meta.errors.length && (
                    <p className="tabvo-countdown-error" id={`${id}-date-error`} role="alert">
                      {field.state.meta.errors.join(' ')}
                    </p>
                  )}
                </div>
              )}
            </form.Field>
            <form.Field
              name="timeZone"
              validators={{ onChange: validateZone, onSubmit: validateZone }}
            >
              {(field) => (
                <div className="tabvo-countdown-field">
                  <Label htmlFor={`${id}-zone`}>{t('时区', 'Time zone')}</Label>
                  <NativeSelect
                    className="w-full"
                    id={`${id}-zone`}
                    value={field.state.value}
                    onChange={(event) => field.handleChange(event.target.value)}
                    onBlur={field.handleBlur}
                    disabled={saving}
                    aria-invalid={field.state.meta.errors.length > 0}
                    aria-describedby={`${id}-hint${field.state.meta.errors.length ? ` ${id}-zone-error` : ''}`}
                  >
                    {zones.map((zone) => (
                      <NativeSelectOption value={zone.value} key={zone.value}>
                        {zone.label}
                      </NativeSelectOption>
                    ))}
                  </NativeSelect>
                  {!!field.state.meta.errors.length && (
                    <p className="tabvo-countdown-error" id={`${id}-zone-error`} role="alert">
                      {field.state.meta.errors.join(' ')}
                    </p>
                  )}
                </div>
              )}
            </form.Field>
            <p className="tabvo-countdown-hint" id={`${id}-hint`}>
              {t(
                '按所选时区的日历日期计算天数，不设置提醒。',
                'Counts calendar days in the selected time zone. No reminders are scheduled.',
              )}
            </p>
            {error && (
              <p className="tabvo-countdown-error" role="alert">
                {error}
              </p>
            )}
            <div className="tabvo-countdown-actions">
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

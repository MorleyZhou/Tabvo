import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { useForm } from '@tanstack/react-form';
import { Pause, Play, RotateCcw, Timer } from 'lucide-react';
import { Button } from '../../components/ui/button';
import { Input } from '../../components/ui/input';
import { Label } from '../../components/ui/label';
import type {
  WidgetPreviewProps,
  WidgetSettingsProps,
  WidgetViewProps,
} from '../../widget-system/contract';
import { useT } from '../../ui/store';
import { Modal } from '../../ui/primitives';
import { parseFocusDuration, resetFocusConfig, type FocusConfig } from './config';
import {
  FocusActionRunner,
  focusRemainingMs,
  formatFocusTime,
  subscribeFocusTime,
  type FocusAction,
} from './timer';
import { FocusSettingsSessions, type FocusSettingsSession } from './settings-session';
import './styles.css';

function useAlive() {
  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);
  return alive;
}

function FocusFace({
  config,
  remainingMs,
  sizeId,
  language,
  children,
  busy = false,
}: {
  config: Readonly<FocusConfig>;
  remainingMs: number;
  sizeId: string;
  language: 'zh-CN' | 'en';
  children: ReactNode;
  busy?: boolean;
}) {
  const t = (zh: string, en: string) => (language === 'en' ? en : zh);
  const complete = config.status !== 'idle' && remainingMs === 0;
  const status = complete
    ? t('已完成', 'Complete')
    : config.status === 'running'
      ? t('专注中', 'Focusing')
      : config.status === 'paused'
        ? t('已暂停', 'Paused')
        : t('就绪', 'Ready');
  return (
    <section
      className="tabvo-focus"
      data-size={sizeId}
      data-state={complete ? 'complete' : config.status}
      aria-busy={busy}
    >
      <div className="tabvo-focus-heading" title={config.label || t('专注计时', 'Focus timer')}>
        <Timer size={13} aria-hidden="true" />
        <span>{config.label || t('专注计时', 'Focus timer')}</span>
      </div>
      <span className="tabvo-focus-status" role="status">
        {status}
      </span>
      <span
        className="tabvo-focus-time"
        role="timer"
        aria-live="off"
        aria-label={t('剩余时间', 'Time remaining')}
      >
        {formatFocusTime(remainingMs)}
      </span>
      <div className="tabvo-focus-actions">{children}</div>
    </section>
  );
}

export function View({ instance, size, ctx }: WidgetViewProps<FocusConfig>) {
  const config = instance.config;
  const [instant, setInstant] = useState(Date.now);
  const [busy, setBusy] = useState(false);
  const [open, setOpen] = useState(false);
  const [configuring, setConfiguring] = useState<FocusSettingsSession | null>(null);
  const [settingsSessions] = useState(() => new FocusSettingsSessions());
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
  const [runner] = useState(() => new FocusActionRunner());
  const alive = useAlive();
  const active = ctx.visibility === 'active' && !ctx.signal.aborted;
  useEffect(
    () => subscribeFocusTime(config, { active, signal: ctx.signal, onTick: setInstant }),
    [active, ctx.signal, config.status, config.endsAt, config.remainingMs],
  );
  useEffect(() => {
    const close = () => changeDialog(false);
    close();
    ctx.signal.addEventListener('abort', close, { once: true });
    return () => ctx.signal.removeEventListener('abort', close);
  }, [active, ctx.editing, ctx.signal, instance.instanceId, size.id]);
  const remainingMs = focusRemainingMs(config, active ? Date.now() : instant);
  const t = (zh: string, en: string) => (ctx.language === 'en' ? en : zh);
  const action: FocusAction =
    remainingMs === 0 || config.status === 'idle'
      ? 'start'
      : config.status === 'running'
        ? 'pause'
        : 'resume';
  const actionLabel =
    action === 'pause'
      ? t('暂停', 'Pause')
      : action === 'resume'
        ? t('继续', 'Resume')
        : remainingMs === 0
          ? t('再来一次', 'Restart')
          : t('开始', 'Start');
  const disabled = busy || ctx.editing || !active;
  const canInteract = () => !ctx.editing && ctx.visibility === 'active' && !ctx.signal.aborted;
  async function run(next: FocusAction) {
    if (!canInteract() || busy || runner.isPending) return;
    setBusy(true);
    try {
      await runner.run(next, instance, ctx, Date.now());
    } finally {
      if (alive.current) setBusy(false);
    }
  }
  const controls = (
    <>
      <Button type="button" size="xs" disabled={disabled} onClick={() => void run(action)}>
        {action === 'pause' ? (
          <Pause size={12} aria-hidden="true" />
        ) : (
          <Play size={12} aria-hidden="true" />
        )}
        {actionLabel}
      </Button>
      <Button
        type="button"
        variant="ghost"
        size="icon-xs"
        aria-label={t('重置计时', 'Reset timer')}
        title={t('重置计时', 'Reset timer')}
        disabled={disabled || config.status === 'idle'}
        onClick={() => void run('reset')}
      >
        <RotateCcw size={12} aria-hidden="true" />
      </Button>
    </>
  );
  return (
    <>
      {size.id === 'compact' ? (
        <Button
          type="button"
          variant="ghost"
          data-widget-drag-surface
          className="tabvo-focus-compact"
          disabled={disabled}
          aria-label={
            t('打开专注计时，剩余 ', 'Open focus timer, remaining ') + formatFocusTime(remainingMs)
          }
          title={config.label || t('专注计时', 'Focus timer')}
          onClick={() => {
            if (canInteract() && !busy) {
              changeDialog(true);
            }
          }}
        >
          <strong role="timer" aria-live="off">
            {formatFocusTime(remainingMs)}
          </strong>
          <span>{config.label || t('专注', 'Focus')}</span>
        </Button>
      ) : (
        <FocusFace
          config={config}
          remainingMs={remainingMs}
          sizeId={size.id}
          language={ctx.language}
          busy={busy}
        >
          {controls}
        </FocusFace>
      )}
      <Modal
        open={open && size.id === 'compact' && active && !ctx.editing}
        onOpenChange={changeDialog}
        onOpenChangeComplete={(next) => {
          if (!next && !openState.current) setConfiguring(null);
        }}
        title={config.label || t('专注计时', 'Focus timer')}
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
          <div className="tabvo-focus-dialog">
            <div className="tabvo-focus-dialog-face">
              <FocusFace
                config={config}
                remainingMs={remainingMs}
                sizeId="2x1"
                language={ctx.language}
                busy={busy}
              >
                {controls}
              </FocusFace>
            </div>
            <Button
              type="button"
              variant="outline"
              disabled={disabled}
              onClick={() => {
                if (canInteract()) setConfiguring(settingsSessions.begin(latest.current));
              }}
            >
              {t('调整时长与名称', 'Duration and label')}
            </Button>
          </div>
        )}
      </Modal>
    </>
  );
}

/** A gallery preview has no clock subscription, actions or persistence. */
export function Preview({ instance, size, language }: WidgetPreviewProps<FocusConfig>) {
  const config = resetFocusConfig(instance.config.durationMinutes, instance.config.label);
  if (size.id === 'compact')
    return (
      <div className="tabvo-focus-compact" aria-hidden="true">
        <strong>{formatFocusTime(config.remainingMs)}</strong>
        <span>{config.label || (language === 'en' ? 'Focus' : '专注')}</span>
      </div>
    );
  return (
    <FocusFace
      config={config}
      remainingMs={config.remainingMs}
      sizeId={size.id}
      language={language}
    >
      <span className="tabvo-focus-preview-action">
        <Play size={12} aria-hidden="true" />
        {language === 'en' ? 'Start' : '开始'}
      </span>
      <RotateCcw size={13} aria-hidden="true" />
    </FocusFace>
  );
}

export function Settings({ value, onSave, onCancel }: WidgetSettingsProps<FocusConfig>) {
  const t = useT();
  const id = useId();
  const alive = useAlive();
  const [initial] = useState(() => ({ ...value }));
  const [error, setError] = useState('');
  const durationLocked = initial.status === 'running' && focusRemainingMs(initial, Date.now()) > 0;
  const form = useForm({
    defaultValues: { label: initial.label, durationMinutes: String(initial.durationMinutes) },
    onSubmit: async ({ value }) => {
      setError('');
      try {
        await onSave(
          resetFocusConfig(
            durationLocked
              ? initial.durationMinutes
              : parseFocusDuration(Number(value.durationMinutes)),
            value.label,
          ),
        );
      } catch (failure) {
        if (alive.current)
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
      className="tabvo-focus-settings"
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        if (!form.state.isSubmitting) void form.handleSubmit();
      }}
    >
      <form.Subscribe
        selector={(state) => ({
          saving: state.isSubmitting,
          canSubmit: state.canSubmit,
          dirty: state.isDirty,
        })}
      >
        {({ saving, canSubmit, dirty }) => (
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
                    placeholder={t('例如：写作', 'For example: Writing')}
                    onBlur={field.handleBlur}
                    onChange={(event) => field.handleChange(event.target.value)}
                    disabled={saving}
                    aria-invalid={field.state.meta.errors.length > 0}
                    aria-describedby={
                      field.state.meta.errors.length ? `${id}-label-error` : undefined
                    }
                  />
                  {!!field.state.meta.errors.length && (
                    <p className="tabvo-focus-error" role="alert" id={`${id}-label-error`}>
                      {field.state.meta.errors.join(' ')}
                    </p>
                  )}
                </div>
              )}
            </form.Field>
            <form.Field
              name="durationMinutes"
              validators={{
                onChange: ({ value }) => {
                  try {
                    parseFocusDuration(Number(value));
                  } catch {
                    return t(
                      '请输入 1–180 的整数分钟。',
                      'Enter a whole number from 1 to 180 minutes.',
                    );
                  }
                  return undefined;
                },
              }}
            >
              {(field) => (
                <div className="field">
                  <Label htmlFor={`${id}-duration`}>
                    {t('时长（分钟）', 'Duration (minutes)')}
                  </Label>
                  <Input
                    id={`${id}-duration`}
                    type="number"
                    inputMode="numeric"
                    min={1}
                    max={180}
                    step={1}
                    value={field.state.value}
                    onBlur={field.handleBlur}
                    onChange={(event) => field.handleChange(event.target.value)}
                    disabled={saving || durationLocked}
                    aria-invalid={field.state.meta.errors.length > 0}
                    aria-describedby={`${id}-duration-hint${field.state.meta.errors.length ? ` ${id}-duration-error` : ''}`}
                  />
                  <p className="tabvo-focus-hint" id={`${id}-duration-hint`}>
                    {durationLocked
                      ? t(
                          '计时中无法修改时长，请先暂停或重置。',
                          'Pause or reset the timer before changing its duration.',
                        )
                      : t('仅更改这个计时器。', 'Changes only this timer.')}
                  </p>
                  {!!field.state.meta.errors.length && (
                    <p className="tabvo-focus-error" role="alert" id={`${id}-duration-error`}>
                      {field.state.meta.errors.join(' ')}
                    </p>
                  )}
                </div>
              )}
            </form.Field>
            <p className="tabvo-focus-hint">
              {t(
                '保存会停止并重置本次计时。关闭页面后不会提醒，重新打开会按截止时间恢复。',
                'Saving stops and resets this timer. There is no reminder while the page is closed; reopening restores the countdown from its deadline.',
              )}
            </p>
            {error && (
              <p className="tabvo-focus-error" role="alert">
                {error}
              </p>
            )}
            <div className="tabvo-focus-settings-actions">
              <Button type="button" variant="outline" disabled={saving} onClick={onCancel}>
                {t('取消', 'Cancel')}
              </Button>
              <Button type="submit" disabled={saving || !canSubmit || !dirty}>
                {saving ? t('保存中…', 'Saving…') : t('保存并重置', 'Save and reset')}
              </Button>
            </div>
          </>
        )}
      </form.Subscribe>
    </form>
  );
}

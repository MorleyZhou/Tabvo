import type { WidgetHostContext, WidgetInstance } from '../../widget-system/contract';
import { parseFocusConfig, resetFocusConfig, type FocusConfig } from './config';

export type FocusAction = 'start' | 'pause' | 'resume' | 'reset';

export function focusRemainingMs(config: Readonly<FocusConfig>, now: number): number {
  if (config.status !== 'running') return config.remainingMs;
  return Math.min(config.remainingMs, Math.max(0, config.endsAt! - now));
}

export function formatFocusTime(remainingMs: number): string {
  const seconds = Math.max(0, Math.ceil(remainingMs / 1000));
  return `${String(Math.floor(seconds / 60)).padStart(2, '0')}:${String(seconds % 60).padStart(2, '0')}`;
}

/** Only explicit user actions produce a configuration write. Completion is derived. */
export function focusActionConfig(
  value: Readonly<FocusConfig>,
  action: FocusAction,
  now: number,
): FocusConfig | null {
  const config = parseFocusConfig(value);
  if (!Number.isSafeInteger(now) || now < 0 || now > Number.MAX_SAFE_INTEGER - 180 * 60_000)
    throw new Error('Invalid focus timer timestamp.');
  const remainingMs = focusRemainingMs(config, now);
  if (action === 'reset')
    return config.status === 'idle' ? null : resetFocusConfig(config.durationMinutes, config.label);
  if (action === 'pause')
    return config.status === 'running' && remainingMs > 0
      ? { ...config, status: 'paused', endsAt: null, remainingMs }
      : null;
  if (action === 'resume')
    return config.status === 'paused'
      ? { ...config, status: 'running', endsAt: now + remainingMs }
      : null;
  if (action === 'start')
    return config.status === 'idle' || remainingMs === 0
      ? {
          ...config,
          status: 'running',
          endsAt: now + config.durationMinutes * 60_000,
          remainingMs: config.durationMinutes * 60_000,
        }
      : null;
  return null;
}

/** One runner per mounted instance; an accepted revision waits for the host's new snapshot. */
export class FocusActionRunner {
  private pending = false;
  private acceptedKey: string | undefined;

  get isPending(): boolean {
    return this.pending;
  }

  async run(
    action: FocusAction,
    instance: WidgetInstance<FocusConfig>,
    ctx: Pick<
      WidgetHostContext<FocusConfig>,
      'editing' | 'visibility' | 'signal' | 'updateConfig' | 'reportError'
    >,
    now: number,
  ): Promise<boolean> {
    const key = `${instance.instanceId}:${instance.revision}`;
    if (
      this.pending ||
      this.acceptedKey === key ||
      ctx.editing ||
      ctx.visibility !== 'active' ||
      ctx.signal.aborted
    )
      return false;
    this.pending = true;
    try {
      const next = focusActionConfig(instance.config, action, now);
      if (!next) return false;
      await ctx.updateConfig(next);
      this.acceptedKey = key;
      return true;
    } catch (error) {
      ctx.reportError(error);
      return false;
    } finally {
      this.pending = false;
    }
  }
}

/** Local display clock only. Suspension, abort, completion and cleanup release its timer. */
export function subscribeFocusTime(
  config: Readonly<FocusConfig>,
  options: {
    active: boolean;
    signal: AbortSignal;
    onTick: (now: number) => void;
    now?: () => number;
  },
): () => void {
  if (!options.active || options.signal.aborted) return () => {};
  let timer: ReturnType<typeof setInterval> | undefined;
  let stopped = false;
  const stop = () => {
    stopped = true;
    if (timer !== undefined) clearInterval(timer);
    options.signal.removeEventListener('abort', stop);
  };
  const tick = () => {
    if (stopped || options.signal.aborted) return stop();
    const now = (options.now ?? Date.now)();
    options.onTick(now);
    if (config.status !== 'running' || focusRemainingMs(config, now) === 0) stop();
  };
  options.signal.addEventListener('abort', stop, { once: true });
  tick();
  if (!stopped) timer = setInterval(tick, 1000);
  return stop;
}

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { WidgetHostContext, WidgetInstance } from '../src/widget-system/contract';
import { createFocusConfig, parseFocusConfig, type FocusConfig } from '../src/widgets/focus/config';
import {
  FocusActionRunner,
  focusActionConfig,
  focusRemainingMs,
  formatFocusTime,
  subscribeFocusTime,
} from '../src/widgets/focus/timer';

const now = 1_000_000;
function instance(
  id = 'one',
  config = createFocusConfig(),
  revision = 0,
): WidgetInstance<FocusConfig> {
  return {
    instanceId: id,
    componentType: 'focus',
    configVersion: 1,
    sizeId: '2x1',
    revision,
    config,
  };
}
function context(): WidgetHostContext<FocusConfig> {
  return {
    language: 'en',
    editing: false,
    visibility: 'active',
    signal: new AbortController().signal,
    updateConfig: vi.fn(async () => {}),
    reportError: vi.fn(),
    requestSize: vi.fn(async () => {}),
    openSidebar: vi.fn(async () => {}),
  };
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(now);
});
afterEach(() => {
  vi.clearAllTimers();
  vi.useRealTimers();
});

describe('deadline-based focus timer', () => {
  it('reconstructs the correct remaining time after reload and sleeping past the deadline', () => {
    const running = focusActionConfig(createFocusConfig(), 'start', now)!;
    const reloaded = parseFocusConfig(JSON.parse(JSON.stringify(running)));
    expect(focusRemainingMs(reloaded, now + 145_678)).toBe(1_354_322);
    expect(focusRemainingMs(reloaded, now + 8 * 60 * 60_000)).toBe(0);
    expect(reloaded.status).toBe('running');
    expect(reloaded).toEqual(running);
    expect(focusRemainingMs(reloaded, now - 50_000)).toBe(1_500_000);
  });

  it('freezes the exact paused milliseconds and resumes from a new deadline', () => {
    const running = focusActionConfig(createFocusConfig(), 'start', now)!;
    const paused = focusActionConfig(running, 'pause', now + 45_250)!;
    expect(paused).toMatchObject({ status: 'paused', endsAt: null, remainingMs: 1_454_750 });
    expect(focusRemainingMs(paused, now + 5_000_000)).toBe(1_454_750);
    const resumed = focusActionConfig(paused, 'resume', now + 5_000_000)!;
    expect(resumed.endsAt).toBe(now + 5_000_000 + 1_454_750);
    expect(focusRemainingMs(resumed, now + 5_001_250)).toBe(1_453_500);
    expect(focusActionConfig(resumed, 'reset', now + 5_001_250)).toEqual(createFocusConfig());
  });

  it('requires an explicit restart after completion and ignores invalid state actions', () => {
    const initial = createFocusConfig();
    expect(focusActionConfig(initial, 'pause', now)).toBeNull();
    expect(focusActionConfig(initial, 'resume', now)).toBeNull();
    expect(focusActionConfig(initial, 'reset', now)).toBeNull();
    const running = focusActionConfig(initial, 'start', now)!;
    expect(focusActionConfig(running, 'start', now + 1)).toBeNull();
    expect(focusActionConfig(running, 'pause', running.endsAt!)).toBeNull();
    expect(focusActionConfig(running, 'start', running.endsAt! + 2000)).toMatchObject({
      status: 'running',
      endsAt: running.endsAt! + 2000 + initial.remainingMs,
    });
    expect(() => focusActionConfig(initial, 'start', Number.NaN)).toThrow();
  });

  it('rounds visible seconds up without completing early, including durations above one hour', () => {
    expect(formatFocusTime(1)).toBe('00:01');
    expect(formatFocusTime(60_001)).toBe('01:01');
    expect(formatFocusTime(0)).toBe('00:00');
    expect(formatFocusTime(180 * 60_000)).toBe('180:00');
  });
});

describe('focus display subscriptions', () => {
  it('ticks locally once a second and releases its interval on completion without mutating config', () => {
    const running = { ...createFocusConfig(), status: 'running', endsAt: now + 2500 } as const;
    const onTick = vi.fn();
    const stop = subscribeFocusTime(running, {
      active: true,
      signal: new AbortController().signal,
      onTick,
    });
    expect(onTick).toHaveBeenCalledWith(now);
    vi.advanceTimersByTime(3000);
    expect(onTick).toHaveBeenCalledTimes(4);
    expect(focusRemainingMs(running, onTick.mock.lastCall![0])).toBe(0);
    expect(vi.getTimerCount()).toBe(0);
    expect(running.status).toBe('running');
    expect(running.endsAt).toBe(now + 2500);
    stop();
  });

  it('does no work while suspended, refreshes immediately on activation and stops after abort', () => {
    const running = focusActionConfig(createFocusConfig(), 'start', now)!;
    const controller = new AbortController();
    const onTick = vi.fn();
    subscribeFocusTime(running, { active: false, signal: controller.signal, onTick });
    expect(onTick).not.toHaveBeenCalled();
    expect(vi.getTimerCount()).toBe(0);
    vi.setSystemTime(now + 60_000);
    subscribeFocusTime(running, { active: true, signal: controller.signal, onTick });
    expect(onTick).toHaveBeenLastCalledWith(now + 60_000);
    expect(vi.getTimerCount()).toBe(1);
    controller.abort();
    vi.advanceTimersByTime(5000);
    expect(onTick).toHaveBeenCalledOnce();
    expect(vi.getTimerCount()).toBe(0);
  });

  it('cleans up on suspension/unmount and never subscribes paused or already-aborted instances', () => {
    const running = focusActionConfig(createFocusConfig(), 'start', now)!;
    const controller = new AbortController();
    const onTick = vi.fn();
    const stop = subscribeFocusTime(running, { active: true, signal: controller.signal, onTick });
    stop();
    vi.advanceTimersByTime(5000);
    expect(onTick).toHaveBeenCalledOnce();
    const paused = focusActionConfig(running, 'pause', now + 1)!;
    subscribeFocusTime(paused, { active: true, signal: controller.signal, onTick });
    expect(vi.getTimerCount()).toBe(0);
    controller.abort();
    onTick.mockClear();
    subscribeFocusTime(running, { active: true, signal: controller.signal, onTick });
    expect(onTick).not.toHaveBeenCalled();
  });
});

describe('focus action writes', () => {
  it('serializes repeated clicks and waits for a fresh host revision after an accepted write', async () => {
    let resolve!: () => void;
    const accepted = new Promise<void>((done) => {
      resolve = done;
    });
    const ctx = { ...context(), updateConfig: vi.fn((_next: FocusConfig) => accepted) };
    const runner = new FocusActionRunner();
    const original = instance();
    const pending = runner.run('start', original, ctx, now);
    expect(runner.isPending).toBe(true);
    expect(await runner.run('start', original, ctx, now + 1)).toBe(false);
    expect(ctx.updateConfig).toHaveBeenCalledOnce();
    resolve();
    expect(await pending).toBe(true);
    expect(runner.isPending).toBe(false);
    expect(await runner.run('start', original, ctx, now + 2)).toBe(false);
    const running = ctx.updateConfig.mock.calls[0]![0] as FocusConfig;
    expect(await runner.run('pause', instance('one', running, 1), ctx, now + 1000)).toBe(true);
    expect(ctx.updateConfig).toHaveBeenCalledTimes(2);
  });

  it('keeps failed writes recoverable without replacing the last persisted visible config', async () => {
    const failure = new Error('Revision conflict');
    const ctx = {
      ...context(),
      updateConfig: vi.fn(async (_next: FocusConfig): Promise<void> => {
        throw failure;
      }),
    };
    const runner = new FocusActionRunner();
    const original = instance();
    expect(await runner.run('start', original, ctx, now)).toBe(false);
    expect(ctx.reportError).toHaveBeenCalledWith(failure);
    expect(original.config).toEqual(createFocusConfig());
    ctx.updateConfig.mockResolvedValueOnce(undefined);
    expect(await runner.run('start', original, ctx, now + 1)).toBe(true);
  });

  it('keeps concurrent instances independent and blocks writes during editing, suspension or disposal', async () => {
    const first = new FocusActionRunner(),
      second = new FocusActionRunner();
    const firstContext = context(),
      secondContext = context();
    await Promise.all([
      first.run('start', instance('first'), firstContext, now),
      second.run(
        'start',
        instance('second', { ...createFocusConfig(), label: 'Reading' }),
        secondContext,
        now + 5000,
      ),
    ]);
    expect(firstContext.updateConfig).toHaveBeenCalledWith(
      expect.objectContaining({ endsAt: now + 1_500_000, label: '' }),
    );
    expect(secondContext.updateConfig).toHaveBeenCalledWith(
      expect.objectContaining({ endsAt: now + 1_505_000, label: 'Reading' }),
    );
    const blocked = context();
    const controller = new AbortController();
    controller.abort();
    for (const patch of [
      { editing: true },
      { visibility: 'suspended' as const },
      { signal: controller.signal },
    ]) {
      expect(
        await new FocusActionRunner().run('start', instance(), { ...blocked, ...patch }, now),
      ).toBe(false);
    }
    expect(blocked.updateConfig).not.toHaveBeenCalled();
  });
});

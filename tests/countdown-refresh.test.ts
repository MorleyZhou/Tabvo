import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { getCountdownDays } from '../src/widgets/countdown/calendar';
import { watchCountdownTime } from '../src/widgets/countdown/refresh';

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date('2026-12-31T23:59:37.500Z'));
});
afterEach(() => vi.useRealTimers());

describe('active countdown refresh lifecycle', () => {
  it('refreshes immediately and at the next calendar minute rather than one minute after mounting', () => {
    const values: number[] = [];
    const stop = watchCountdownTime(
      (instant) => values.push(getCountdownDays('2027-01-01', 'UTC', instant)),
      new AbortController().signal,
    );
    expect(values).toEqual([1]);
    vi.advanceTimersByTime(22_499);
    expect(values).toEqual([1]);
    vi.advanceTimersByTime(1);
    expect(values).toEqual([1, 0]);
    vi.advanceTimersByTime(60_000);
    expect(values).toEqual([1, 0, 0]);
    stop();
  });

  it('stops while suspended and reads fresh time immediately when started again', () => {
    const controller = new AbortController();
    const refresh = vi.fn();
    const suspend = watchCountdownTime(refresh, controller.signal);
    suspend();
    suspend();
    vi.advanceTimersByTime(3_600_000);
    expect(refresh).toHaveBeenCalledTimes(1);
    const stop = watchCountdownTime(refresh, controller.signal);
    expect(refresh).toHaveBeenCalledTimes(2);
    expect(refresh.mock.calls.at(-1)?.[0].toISOString()).toBe('2027-01-01T00:59:37.500Z');
    vi.advanceTimersByTime(22_500);
    expect(refresh).toHaveBeenCalledTimes(3);
    stop();
    expect(vi.getTimerCount()).toBe(0);
  });

  it('cancels pending work on abort and does not restart disposed instances', () => {
    const controller = new AbortController();
    const refresh = vi.fn();
    const stop = watchCountdownTime(refresh, controller.signal);
    controller.abort();
    vi.advanceTimersByTime(86_400_000);
    watchCountdownTime(refresh, controller.signal)();
    expect(refresh).toHaveBeenCalledTimes(1);
    expect(vi.getTimerCount()).toBe(0);
    stop();
  });

  it('does not enqueue a timer if disposal occurs during the initial refresh', () => {
    const controller = new AbortController();
    const refresh = vi.fn(() => controller.abort());
    watchCountdownTime(refresh, controller.signal);
    expect(refresh).toHaveBeenCalledTimes(1);
    expect(vi.getTimerCount()).toBe(0);
  });
});

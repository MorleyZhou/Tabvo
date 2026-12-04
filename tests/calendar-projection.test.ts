import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
const data = vi.hoisted(() => ({ read: vi.fn(), subscribe: vi.fn(), stop: vi.fn() }));
vi.mock('../src/data', () => ({
  repository: { readSnapshot: data.read, subscribe: data.subscribe },
}));
import { calendarProjection } from '../src/widgets/calendar/projection';
const event = (id: string, allDay: boolean, start: string, end: string) => ({
  id,
  calendarId: 'work',
  title: id,
  description: 'private description',
  allDay,
  start,
  end,
  timeZone: 'UTC',
  revision: 2,
  createdAt: 1,
  updatedAt: 2,
});
const snapshot = {
  calendars: [{ id: 'work' }],
  calendarEvents: [
    event('ongoing', true, '2026-12-03', '2026-12-05'),
    event('ended-all-day', true, '2026-12-03', '2026-12-04'),
    event('future', false, '2026-12-04T13:00:00Z', '2026-12-04T14:00:00Z'),
    event('ended-timed', false, '2026-12-04T10:00:00Z', '2026-12-04T11:00:00Z'),
  ],
};
const scope = { calendarId: 'work', timeZone: 'UTC', view: 'month' as const };
beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date('2026-12-04T12:00:00Z'));
  vi.clearAllMocks();
  data.read.mockResolvedValue(snapshot);
  data.subscribe.mockReturnValue(data.stop);
});
afterEach(() => vi.useRealTimers());
describe('scoped calendar DTO projection', () => {
  it('includes historical DTOs for arbitrary selected dates without exposing event descriptions', async () => {
    const result = await calendarProjection.read(scope, new AbortController().signal);
    expect(result.items.map((item) => item.id)).toEqual([
      'ended-all-day',
      'ongoing',
      'ended-timed',
      'future',
    ]);
    for (const item of result.items) {
      expect(item).not.toHaveProperty('description');
      expect(item).not.toHaveProperty('revision');
    }
  });
  it('rejects missing calendars and aborted reads without returning global events', async () => {
    await expect(
      calendarProjection.read({ ...scope, calendarId: 'deleted' }, new AbortController().signal),
    ).rejects.toThrow('删除');
    data.read.mockClear();
    await expect(calendarProjection.read(scope, AbortSignal.abort())).rejects.toMatchObject({
      name: 'AbortError',
    });
    expect(data.read).not.toHaveBeenCalled();
    let done!: (value: typeof snapshot) => void;
    data.read.mockReturnValue(
      new Promise((resolve) => {
        done = resolve;
      }),
    );
    const controller = new AbortController();
    const pending = calendarProjection.read(scope, controller.signal);
    controller.abort();
    done(snapshot);
    await expect(pending).rejects.toMatchObject({ name: 'AbortError' });
  });
  it('releases business subscriptions without starting redundant data-read timers', () => {
    const changed = vi.fn();
    const stop = calendarProjection.subscribe(scope, changed);
    expect(changed).not.toHaveBeenCalled();
    vi.advanceTimersByTime(60_000);
    expect(changed).not.toHaveBeenCalled();
    stop();
    expect(data.stop).toHaveBeenCalledOnce();
    expect(vi.getTimerCount()).toBe(0);
  });
});

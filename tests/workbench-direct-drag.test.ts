import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  canStartWidgetDrag,
  crossedWidgetDragThreshold,
  WIDGET_HOLD_DELAY,
  WidgetHoldGesture,
} from '../src/workspace/drag';
import {
  rearrangeWidgetInViewport,
  addWidgetInViewport,
  projectViewport,
} from '../src/workspace/layout';
import type { WidgetPlacement } from '../src/widget-system/contract';

describe('widget long-press gesture lifecycle', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => {
    vi.clearAllTimers();
    vi.useRealTimers();
  });

  it('leaves a click released before the hold deadline inactive', () => {
    const hold = new WidgetHoldGesture(),
      activate = vi.fn();
    hold.start(activate);
    vi.advanceTimersByTime(399);
    expect(hold.waiting).toBe(true);
    expect(hold.active).toBe(false);
    hold.cancel();
    vi.advanceTimersByTime(1_000);
    expect(activate).not.toHaveBeenCalled();
    expect(hold.waiting).toBe(false);
    expect(hold.active).toBe(false);
    expect(vi.getTimerCount()).toBe(0);
  });

  it.each([
    ['mouse', 6],
    ['touch', 10],
  ])('keeps early %s motion native and cancels its pending activation', (pointer, distance) => {
    const hold = new WidgetHoldGesture(),
      activate = vi.fn();
    hold.start(activate);
    vi.advanceTimersByTime(150);
    expect(hold.move(Number(distance), 0, String(pointer))).toBe(false);
    expect(hold.waiting).toBe(false);
    vi.advanceTimersByTime(WIDGET_HOLD_DELAY);
    expect(activate).not.toHaveBeenCalled();
    expect(hold.active).toBe(false);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('activates exactly once at 400ms despite harmless pointer jitter', () => {
    const hold = new WidgetHoldGesture(),
      activate = vi.fn();
    hold.start(activate);
    vi.advanceTimersByTime(200);
    expect(hold.move(3, 2, 'mouse')).toBe(false);
    vi.advanceTimersByTime(199);
    expect(activate).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(activate).toHaveBeenCalledOnce();
    expect(hold.active).toBe(true);
    expect(hold.waiting).toBe(false);
    vi.advanceTimersByTime(2_000);
    expect(activate).toHaveBeenCalledOnce();
    expect(vi.getTimerCount()).toBe(0);
  });

  it.each([true, false])(
    'does not let an old timer activate a replacement press (explicit cancel: %s)',
    (cancel) => {
      const hold = new WidgetHoldGesture(),
        older = vi.fn(),
        newer = vi.fn();
      hold.start(older);
      vi.advanceTimersByTime(250);
      if (cancel) hold.cancel();
      hold.start(newer);
      vi.advanceTimersByTime(150);
      expect(older).not.toHaveBeenCalled();
      expect(newer).not.toHaveBeenCalled();
      expect(hold.waiting).toBe(true);
      vi.advanceTimersByTime(249);
      expect(newer).not.toHaveBeenCalled();
      vi.advanceTimersByTime(1);
      expect(newer).toHaveBeenCalledOnce();
      expect(older).not.toHaveBeenCalled();
      expect(hold.active).toBe(true);
    },
  );

  it('continues an activated drag through large or reversed motion until cancellation', () => {
    const hold = new WidgetHoldGesture(),
      activate = vi.fn();
    hold.start(activate);
    vi.advanceTimersByTime(WIDGET_HOLD_DELAY);
    expect(hold.move(200, 100, 'touch')).toBe(true);
    expect(hold.move(-100, -200, 'touch')).toBe(true);
    expect(hold.move(0, 0, 'touch')).toBe(true);
    hold.cancel();
    expect(hold.move(200, 100, 'touch')).toBe(false);
    expect(hold.active).toBe(false);
    expect(activate).toHaveBeenCalledOnce();
    expect(vi.getTimerCount()).toBe(0);
  });

  it('allows the activation callback to reject a stale source without leaving an active gesture', () => {
    const hold = new WidgetHoldGesture();
    hold.start(() => hold.cancel());
    vi.advanceTimersByTime(WIDGET_HOLD_DELAY);
    expect(hold.active).toBe(false);
    expect(hold.waiting).toBe(false);
    expect(vi.getTimerCount()).toBe(0);
  });
});

/** Models closest() matches only; no browser or DOM implementation is involved. */
function dragTarget(...matches: string[]): Element {
  return {
    closest: (selector: string) =>
      selector.split(',').some((part) => matches.includes(part)) ? {} : null,
  } as Element;
}
describe('widget long-press control boundaries', () => {
  it.each([
    'input',
    'textarea',
    'select',
    'output',
    '[role="checkbox"]',
    '[role="textbox"]',
    '[data-no-widget-drag]',
  ])('preserves native control interaction for %s even inside a navigation surface', (control) => {
    expect(canStartWidgetDrag(dragTarget(control, '[data-widget-drag-surface]'))).toBe(false);
  });
  it('allows a plain card or explicitly marked navigation button, while leaving action buttons and links alone', () => {
    expect(canStartWidgetDrag(dragTarget())).toBe(true);
    expect(canStartWidgetDrag(dragTarget('button'))).toBe(false);
    expect(canStartWidgetDrag(dragTarget('a'))).toBe(false);
    expect(canStartWidgetDrag(dragTarget('[role="button"]'))).toBe(false);
    expect(canStartWidgetDrag(dragTarget('button', '[data-widget-drag-surface]'))).toBe(true);
  });
});

describe('direct widget arrangement', () => {
  it('leaves small pointer motion as a click and requires deliberate drag motion', () => {
    expect(crossedWidgetDragThreshold(3, 2, 'mouse')).toBe(false);
    expect(crossedWidgetDragThreshold(6, 0, 'mouse')).toBe(true);
    expect(crossedWidgetDragThreshold(6, 0, 'touch')).toBe(false);
    expect(crossedWidgetDragThreshold(0, 10, 'touch')).toBe(true);
    expect(crossedWidgetDragThreshold(Infinity, 0, 'mouse')).toBe(false);
  });
  it('swaps two occupied base-size cells without losing or resizing any instance', () => {
    const layout = [
      { instanceId: 'one', x: 0, y: 0, width: 1, height: 1 },
      { instanceId: 'two', x: 1, y: 0, width: 1, height: 1 },
    ];
    expect(rearrangeWidgetInViewport(layout, 'one', 1, 0, 14)).toEqual([
      { ...layout[0], x: 1 },
      { ...layout[1], x: 0 },
    ]);
    expect(layout[0]!.x).toBe(0);
    expect(rearrangeWidgetInViewport(layout, 'one', 3, 2, 14)?.[0]).toMatchObject({ x: 3, y: 2 });
  });
  it('rejects a mixed-size swap that would overlap another widget or leave the grid', () => {
    const layout = [
      { instanceId: 'large', x: 0, y: 0, width: 4, height: 5 },
      { instanceId: 'small', x: 13, y: 9, width: 1, height: 1 },
    ];
    const before = structuredClone(layout);
    expect(rearrangeWidgetInViewport(layout, 'large', 13, 9, 14)).toBeNull();
    expect(layout).toEqual(before);
    expect(rearrangeWidgetInViewport(layout, 'missing', 0, 0, 14)).toBeNull();
  });
  it('does not report successful mobile reorder or insertion when packing would refill an earlier hole', () => {
    const layout: WidgetPlacement[] = [
      { instanceId: 'A', x: 0, y: 0, width: 4, height: 4 },
      { instanceId: 'B', x: 4, y: 0, width: 2, height: 2 },
      { instanceId: 'C', x: 6, y: 0, width: 4, height: 4 },
      { instanceId: 'D', x: 10, y: 0, width: 1, height: 1 },
      { instanceId: 'E', x: 0, y: 4, width: 4, height: 4 },
    ];
    const before = structuredClone(layout);
    expect(projectViewport(layout, 4).rows).toBe(14);
    expect(rearrangeWidgetInViewport(layout, 'D', 0, 13, 4, 14)).toBeNull();
    expect(
      addWidgetInViewport(
        layout.filter((item) => item.instanceId !== 'D'),
        { instanceId: 'F', x: 0, y: 0, width: 1, height: 1 },
        0,
        14,
        4,
        14,
      ),
    ).toBeNull();
    expect(layout).toEqual(before);
  });
});

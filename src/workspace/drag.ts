/** Moving before the hold completes should remain a native scroll or text gesture. */
export function crossedWidgetDragThreshold(dx: number, dy: number, pointerType: string): boolean {
  return (
    Number.isFinite(dx) &&
    Number.isFinite(dy) &&
    Math.hypot(dx, dy) >= (pointerType === 'touch' ? 10 : 6)
  );
}

export const WIDGET_HOLD_DELAY = 400;

/** One press owns one timer; cancellation cannot activate a later press. */
export class WidgetHoldGesture {
  private timer: ReturnType<typeof setTimeout> | null = null;
  private phase: 'idle' | 'waiting' | 'active' = 'idle';
  get active() {
    return this.phase === 'active';
  }
  get waiting() {
    return this.phase === 'waiting';
  }
  start(activate: () => void): void {
    this.cancel();
    this.phase = 'waiting';
    this.timer = setTimeout(() => {
      this.timer = null;
      this.phase = 'active';
      activate();
    }, WIDGET_HOLD_DELAY);
  }
  move(dx: number, dy: number, pointerType: string): boolean {
    if (this.waiting && crossedWidgetDragThreshold(dx, dy, pointerType)) this.cancel();
    return this.active;
  }
  cancel(): void {
    if (this.timer !== null) clearTimeout(this.timer);
    this.timer = null;
    this.phase = 'idle';
  }
}

export function canStartWidgetDrag(target: Element): boolean {
  if (
    target.closest(
      'input,textarea,select,output,summary,[contenteditable]:not([contenteditable="false"]),[role="checkbox"],[role="switch"],[role="textbox"],[role="combobox"],[data-no-widget-drag]',
    )
  )
    return false;
  return (
    !target.closest('button,a,[role="button"]') || !!target.closest('[data-widget-drag-surface]')
  );
}

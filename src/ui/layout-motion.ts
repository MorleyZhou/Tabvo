export interface LayoutBox {
  readonly left: number;
  readonly top: number;
  readonly width: number;
  readonly height: number;
}

interface LayoutSnapshot {
  readonly element: HTMLElement;
  readonly box: LayoutBox;
}

/** Animate the actual dimensions so resized text stays sharp instead of scaling. */
export function layoutKeyframes(from: LayoutBox, to: LayoutBox): Keyframe[] | undefined {
  const x = from.left - to.left;
  const y = from.top - to.top;
  if (
    [from.left, from.top, from.width, from.height, to.left, to.top, to.width, to.height].some(
      (value) => !Number.isFinite(value),
    ) ||
    Math.min(from.width, from.height, to.width, to.height) <= 0 ||
    [x, y, from.width - to.width, from.height - to.height].every((value) => Math.abs(value) < 0.5)
  )
    return;
  return [
    {
      transform: `translate(${x}px, ${y}px)`,
      width: `${from.width}px`,
      height: `${from.height}px`,
    },
    { transform: 'translate(0px, 0px)', width: `${to.width}px`, height: `${to.height}px` },
  ];
}

/** Owns only visual effects; it never changes placements or widget state. */
export class LayoutMotionController {
  private previous = new Map<string, LayoutSnapshot>();
  private animations = new Map<HTMLElement, Animation>();
  private initialized = false;
  private suspended = false;

  constructor(
    private reducedMotion: () => boolean,
    private options: () => KeyframeAnimationOptions = () => ({
      duration: 280,
      easing: 'cubic-bezier(.2,.8,.2,1)',
    }),
  ) {}

  private measure(container: HTMLElement): Map<string, LayoutSnapshot> {
    const origin = container.getBoundingClientRect();
    return new Map(
      Array.from(
        container.querySelectorAll<HTMLElement>('.workspace-widget[data-instance-id]'),
      ).map((element) => {
        const rect = element.getBoundingClientRect();
        return [
          element.dataset.instanceId!,
          {
            element,
            box: {
              left: rect.left - origin.left,
              top: rect.top - origin.top,
              width: rect.width,
              height: rect.height,
            },
          },
        ];
      }),
    );
  }

  private cancel() {
    this.animations.forEach((animation) => animation.cancel());
    this.animations.clear();
  }

  update(container: HTMLElement, suspended = false): void {
    const wasSuspended = this.suspended;
    this.suspended = suspended;
    // Capture in-flight sizes before canceling, then measure the new grid geometry.
    const visible = this.measure(container);
    const running = new Set(
      [...this.animations]
        .filter(([, animation]) => animation.playState !== 'finished')
        .map(([element]) => element),
    );
    this.cancel();
    const next = this.measure(container);
    const previous = this.previous;
    this.previous = next;
    if (!this.initialized || suspended || wasSuspended || this.reducedMotion()) {
      this.initialized = true;
      return;
    }
    const options = this.options();
    for (const [id, target] of next) {
      const old = previous.get(id);
      if (!old || old.element !== target.element || !target.element.animate) continue;
      const current = visible.get(id);
      const from =
        running.has(target.element) && current
          ? {
              ...current.box,
              // React already applied the next grid position. Remove its displacement
              // to recover the previous animation's current visual position.
              left: current.box.left - (target.box.left - old.box.left),
              top: current.box.top - (target.box.top - old.box.top),
            }
          : old.box;
      const frames = layoutKeyframes(from, target.box);
      if (!frames) continue;
      const animation = target.element.animate(frames, options);
      this.animations.set(target.element, animation);
      animation.onfinish = () => {
        if (this.animations.get(target.element) === animation)
          this.animations.delete(target.element);
      };
    }
  }

  reset(): void {
    this.cancel();
    this.previous.clear();
    this.initialized = false;
    this.suspended = false;
  }
}

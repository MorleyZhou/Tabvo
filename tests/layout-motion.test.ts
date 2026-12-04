import { describe, expect, it, vi } from 'vitest';
import { LayoutMotionController, layoutKeyframes, type LayoutBox } from '../src/ui/layout-motion';

const box = (width = 120, left = 0, height = 120, top = 0): LayoutBox => ({
  width,
  left,
  height,
  top,
});

function fixture() {
  let layout = box();
  let visual: LayoutBox | undefined;
  const animations: {
    cancel: ReturnType<typeof vi.fn>;
    playState: string;
    onfinish: null | (() => void);
  }[] = [];
  const element = {
    dataset: { instanceId: 'notes-instance' },
    getBoundingClientRect: () => visual ?? layout,
    animate: vi.fn((_frames: Keyframe[], _options: KeyframeAnimationOptions) => {
      const animation = {
        playState: 'running',
        onfinish: null as null | (() => void),
        cancel: vi.fn(() => {
          visual = undefined;
        }),
      };
      animations.push(animation);
      return animation as unknown as Animation;
    }),
  };
  const container = {
    getBoundingClientRect: () => box(1000),
    querySelectorAll: () => [element],
  } as unknown as HTMLElement;
  let reduced = false;
  const controller = new LayoutMotionController(() => reduced);
  const update = (next: LayoutBox, dragging = false) => {
    layout = next;
    controller.update(container, dragging);
  };
  return {
    controller,
    element,
    animations,
    update,
    visible: (current: LayoutBox) => {
      visual = current;
    },
    reduce: () => {
      reduced = true;
    },
  };
}

describe('layout geometry motion', () => {
  it('animates dimensions and displacement without scaling the text', () => {
    const frames = layoutKeyframes(box(120, 20, 120, 30), box(256, 156, 256, 166));
    expect(frames).toEqual([
      { transform: 'translate(-136px, -136px)', width: '120px', height: '120px' },
      { transform: 'translate(0px, 0px)', width: '256px', height: '256px' },
    ]);
    expect(JSON.stringify(frames)).not.toContain('scale');
  });

  it('ignores hidden, malformed and subpixel-only changes', () => {
    expect(layoutKeyframes(box(), box(120.2))).toBeUndefined();
    expect(layoutKeyframes(box(0), box())).toBeUndefined();
    expect(layoutKeyframes(box(), box(Number.NaN))).toBeUndefined();
  });

  it('keeps the initial layout immediate and animates a later resize', () => {
    const f = fixture();
    f.update(box());
    expect(f.element.animate).not.toHaveBeenCalled();
    f.update(box(256));
    expect(f.element.animate).toHaveBeenCalledWith(
      layoutKeyframes(box(), box(256)),
      expect.objectContaining({ duration: 280 }),
    );
  });

  it('retargets an interrupted resize from its visible size, canceling the old effect', () => {
    const f = fixture();
    f.update(box());
    f.update(box(256));
    f.visible(box(180, 136));
    f.update(box(392, 136));
    expect(f.animations[0]!.cancel).toHaveBeenCalledOnce();
    expect(f.element.animate).toHaveBeenLastCalledWith(
      layoutKeyframes(box(180), box(392, 136)),
      expect.anything(),
    );
  });

  it('does not fight pointer dragging or animate the drop', () => {
    const f = fixture();
    f.update(box());
    f.update(box(256));
    f.element.animate.mockClear();
    f.update(box(256, 30), true);
    expect(f.animations[0]!.cancel).toHaveBeenCalledOnce();
    f.update(box(256, 136), false);
    expect(f.element.animate).not.toHaveBeenCalled();
    f.update(box(392, 136));
    expect(f.element.animate).toHaveBeenCalledOnce();
  });

  it('cancels motion and uses immediate geometry when reduced motion is enabled', () => {
    const f = fixture();
    f.update(box());
    f.update(box(256));
    f.reduce();
    f.update(box(392));
    expect(f.animations[0]!.cancel).toHaveBeenCalledOnce();
    expect(f.element.animate).toHaveBeenCalledTimes(1);
  });

  it('releases animations on unmount or viewport changes', () => {
    const f = fixture();
    f.update(box());
    f.update(box(256));
    f.controller.reset();
    expect(f.animations[0]!.cancel).toHaveBeenCalledOnce();
    f.update(box(392));
    expect(f.element.animate).toHaveBeenCalledTimes(1);
  });
});

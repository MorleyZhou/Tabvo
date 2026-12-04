import { useEffect, useLayoutEffect, useState, type RefObject } from 'react';
import { LayoutMotionController } from '../ui/layout-motion';

export function useLayoutMotion(
  grid: RefObject<HTMLElement | null>,
  layoutKey: string,
  dragging: boolean,
): void {
  const [controller] = useState(
    () =>
      new LayoutMotionController(
        () => window.matchMedia('(prefers-reduced-motion: reduce)').matches,
        () => {
          const style = grid.current ? getComputedStyle(grid.current) : null;
          const duration = style?.getPropertyValue('--motion-duration-slow').trim();
          return {
            duration: duration ? parseFloat(duration) * (duration.endsWith('ms') ? 1 : 1000) : 280,
            easing:
              style?.getPropertyValue('--motion-ease-standard').trim() ||
              'cubic-bezier(.2,.8,.2,1)',
          };
        },
      ),
  );
  useLayoutEffect(() => {
    if (grid.current) controller.update(grid.current, dragging);
  }, [grid, layoutKey, dragging, controller]);
  useEffect(() => {
    const media = window.matchMedia('(prefers-reduced-motion: reduce)');
    const reset = () => controller.reset();
    media.addEventListener('change', reset);
    window.addEventListener('resize', reset);
    return () => {
      media.removeEventListener('change', reset);
      window.removeEventListener('resize', reset);
      reset();
    };
  }, [controller]);
}

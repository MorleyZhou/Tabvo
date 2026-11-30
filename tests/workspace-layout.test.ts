import { describe, expect, it } from 'vitest';
import type { WorkbenchLayoutItem } from '../src/data/types';
import {
  addWidget,
  DEFAULT_WORKBENCH_LAYOUT,
  getWorkbenchLayout,
  GRID_COLUMNS,
  GRID_ROWS,
  moveWidget,
  moveWidgetInViewport,
  projectLayout,
  removeWidget,
  resizeWidget,
} from '../src/workspace/layout';

function assertFitsWithoutOverlap(layout: WorkbenchLayoutItem[], columns = 7, rows = 5) {
  const occupied = new Set<string>();
  for (const item of layout) {
    expect(item.x).toBeGreaterThanOrEqual(0);
    expect(item.y).toBeGreaterThanOrEqual(0);
    expect(item.x + item.width).toBeLessThanOrEqual(columns);
    expect(item.y + item.height).toBeLessThanOrEqual(rows);
    for (let y = item.y; y < item.y + item.height; y += 1) {
      for (let x = item.x; x < item.x + item.width; x += 1) {
        const cell = `${x}:${y}`;
        expect(occupied.has(cell), `overlap at ${cell}`).toBe(false);
        occupied.add(cell);
      }
    }
  }
}

describe('canonical workbench defaults', () => {
  it('has the specified zero-based 7 × 5 default placement', () => {
    expect([GRID_COLUMNS, GRID_ROWS]).toEqual([7, 5]);
    expect(getWorkbenchLayout()).toEqual([
      { id: 'clock', x: 2, y: 0, width: 3, height: 1 },
      { id: 'search', x: 2, y: 1, width: 3, height: 1 },
      { id: 'notes', x: 5, y: 1, width: 2, height: 1 },
    ]);
    assertFitsWithoutOverlap(getWorkbenchLayout());
  });
  it('distinguishes an omitted layout from a deliberately empty layout', () => {
    expect(getWorkbenchLayout(undefined)).toHaveLength(3);
    expect(getWorkbenchLayout([])).toEqual([]);
  });
  it('returns independent array and record copies', () => {
    const defaults = getWorkbenchLayout();
    defaults[0]!.x = 0;
    expect(DEFAULT_WORKBENCH_LAYOUT[0]!.x).toBe(2);
    const copied = getWorkbenchLayout(defaults);
    copied[0]!.y = 4;
    expect(defaults[0]!.y).toBe(0);
    expect(copied).not.toBe(defaults);
  });
});

describe('viewport-only layout projection', () => {
  it('preserves canonical positions that fit and leaves the input untouched', () => {
    const canonical = getWorkbenchLayout();
    const before = structuredClone(canonical);
    expect(projectLayout(canonical)).toEqual(canonical);
    expect(canonical).toEqual(before);
    expect(projectLayout(canonical)[0]).not.toBe(canonical[0]);
  });
  it('projects the three defaults to separate rows on a two-column mobile grid', () => {
    const canonical = getWorkbenchLayout();
    const mobile = projectLayout(canonical, 2, 5);
    expect(mobile).toEqual([
      { id: 'clock', x: 0, y: 0, width: 2, height: 1 },
      { id: 'search', x: 0, y: 1, width: 2, height: 1 },
      { id: 'notes', x: 0, y: 2, width: 2, height: 1 },
    ]);
    assertFitsWithoutOverlap(mobile, 2, 5);
    expect(canonical).toEqual(DEFAULT_WORKBENCH_LAYOUT);
  });
  it('keeps valid positions on five columns and scans for the displaced note', () => {
    const projected = projectLayout(getWorkbenchLayout(), 5, 5);
    expect(projected.slice(0, 2)).toEqual(DEFAULT_WORKBENCH_LAYOUT.slice(0, 2));
    expect(projected[2]).toMatchObject({ id: 'notes', x: 0, y: 0, width: 2, height: 1 });
    assertFitsWithoutOverlap(projected, 5, 5);
  });
  it('compacts a fragmented mobile projection instead of hiding the large note', () => {
    const canonical: WorkbenchLayoutItem[] = [
      { id: 'clock', x: 0, y: 1, width: 3, height: 1 },
      { id: 'search', x: 0, y: 3, width: 3, height: 1 },
      { id: 'notes', x: 4, y: 0, width: 2, height: 2 },
    ];
    const before = structuredClone(canonical);
    const mobile = projectLayout(canonical, 2, 5);
    expect(mobile.map(({ id }) => id)).toEqual(['clock', 'search', 'notes']);
    expect(mobile[2]).toMatchObject({ x: 0, y: 2, width: 2, height: 2 });
    assertFitsWithoutOverlap(mobile, 2, 5);
    expect(canonical).toEqual(before);
  });
  it('does not silently drop components when a requested grid is too small', () => {
    expect(() => projectLayout(getWorkbenchLayout(), 2, 1)).toThrow(RangeError);
    for (const columns of [0, -1, 2.5, Number.NaN])
      expect(() => projectLayout([], columns, 5)).toThrow(RangeError);
    expect(projectLayout([], 2, 5)).toEqual([]);
  });
});

describe('moving widgets', () => {
  it('clamps movement to edges and preserves every other record and the input', () => {
    const canonical = getWorkbenchLayout();
    const before = structuredClone(canonical);
    const bottomRight = moveWidget(canonical, 'notes', 100, 100)!;
    expect(bottomRight[2]).toMatchObject({ x: 5, y: 4 });
    const topLeft = moveWidget(canonical, 'notes', -10, -10)!;
    expect(topLeft[2]).toMatchObject({ x: 0, y: 0 });
    expect(bottomRight.slice(0, 2)).toEqual(canonical.slice(0, 2));
    expect(canonical).toEqual(before);
    assertFitsWithoutOverlap(bottomRight);
    assertFitsWithoutOverlap(topLeft);
  });
  it('rejects collisions while allowing touching rectangle edges', () => {
    const canonical = getWorkbenchLayout();
    expect(moveWidget(canonical, 'notes', 2, 0)).toBeNull();
    const adjacent = moveWidget(canonical, 'notes', 5, 1)!;
    expect(adjacent).toEqual(canonical);
    assertFitsWithoutOverlap(adjacent);
  });
  it('snaps finite fractional positions and rejects invalid/missing targets', () => {
    expect(moveWidget(getWorkbenchLayout(), 'notes', 5.4, 3.6)![2]).toMatchObject({ x: 5, y: 4 });
    expect(moveWidget([], 'notes', 0, 0)).toBeNull();
    expect(moveWidget(getWorkbenchLayout(), 'notes', Number.NaN, 0)).toBeNull();
    expect(moveWidget(getWorkbenchLayout(), 'notes', Number.POSITIVE_INFINITY, 0)).toBeNull();
    expect(moveWidget(getWorkbenchLayout(), 'clock', 0, 0, 2, 5)).toBeNull();
  });
});

describe('moving in a projected viewport', () => {
  it('rejects dragging the five-column clock onto the visible note at (0,0)', () => {
    const canonical = getWorkbenchLayout();
    expect(projectLayout(canonical, 5)[2]).toMatchObject({ id: 'notes', x: 0, y: 0 });
    // Canonical coordinates alone miss this viewport-only collision.
    expect(moveWidget(canonical, 'clock', 0, 0)).not.toBeNull();
    expect(moveWidgetInViewport(canonical, 'clock', 0, 0, 5)).toBeNull();
    expect(canonical).toEqual(DEFAULT_WORKBENCH_LAYOUT);
  });

  it('moves down on mobile without pushing other visible widgets or shrinking W sizes', () => {
    const canonical = getWorkbenchLayout();
    const before = structuredClone(canonical);
    const visibleBefore = projectLayout(canonical, 2);
    const moved = moveWidgetInViewport(canonical, 'clock', 0, 3, 2)!;
    const visibleAfter = projectLayout(moved, 2);
    expect(visibleAfter.find((item) => item.id === 'clock')).toMatchObject({
      x: 0,
      y: 3,
      width: 2,
    });
    expect(visibleAfter.filter((item) => item.id !== 'clock')).toEqual(
      visibleBefore.filter((item) => item.id !== 'clock'),
    );
    expect(
      moved.filter((item) => item.id !== 'notes').map((item) => [item.width, item.height]),
    ).toEqual([
      [3, 1],
      [3, 1],
    ]);
    expect(moved.find((item) => item.id === 'notes')).toMatchObject({ width: 2, height: 1 });
    assertFitsWithoutOverlap(moved);
    assertFitsWithoutOverlap(visibleAfter, 2);
    expect(canonical).toEqual(before);
  });

  it('rejects a mobile collision rather than reflowing a different widget away', () => {
    const canonical = getWorkbenchLayout();
    expect(moveWidgetInViewport(canonical, 'clock', 0, 2, 2)).toBeNull();
    expect(moveWidgetInViewport(canonical, 'notes', 0, 1, 2)).toBeNull();
    expect(canonical).toEqual(DEFAULT_WORKBENCH_LAYOUT);
  });

  it('clamps drops to the visible bounds before restoring canonical sizes', () => {
    const moved = moveWidgetInViewport(getWorkbenchLayout(), 'clock', 100, 100, 2)!;
    expect(moved.find((item) => item.id === 'clock')).toMatchObject({
      x: 0,
      y: 4,
      width: 3,
      height: 1,
    });
    expect(projectLayout(moved, 2).find((item) => item.id === 'clock')).toMatchObject({
      x: 0,
      y: 4,
      width: 2,
    });
    assertFitsWithoutOverlap(moved);
  });

  it('rebases compacted visible positions only for an accepted edit', () => {
    const canonical: WorkbenchLayoutItem[] = [
      { id: 'clock', x: 0, y: 1, width: 3, height: 1 },
      { id: 'search', x: 0, y: 3, width: 3, height: 1 },
      { id: 'notes', x: 4, y: 0, width: 2, height: 2 },
    ];
    const before = structuredClone(canonical);
    const visibleBefore = projectLayout(canonical, 2);
    expect(canonical).toEqual(before);
    const moved = moveWidgetInViewport(canonical, 'search', 0, 4, 2)!;
    const visibleAfter = projectLayout(moved, 2);
    expect(visibleAfter.filter((item) => item.id !== 'search')).toEqual(
      visibleBefore.filter((item) => item.id !== 'search'),
    );
    expect(moved.find((item) => item.id === 'notes')).toMatchObject({
      x: 0,
      y: 2,
      width: 2,
      height: 2,
    });
    expect(moved.find((item) => item.id === 'search')).toMatchObject({
      x: 0,
      y: 4,
      width: 3,
      height: 1,
    });
    expect(canonical).toEqual(before);
    assertFitsWithoutOverlap(moved);
  });

  it('returns independent copies and refuses invalid viewports or missing targets', () => {
    const canonical = getWorkbenchLayout();
    const moved = moveWidgetInViewport(canonical, 'notes', 0, 3, 5)!;
    moved[0]!.x = 0;
    expect(canonical[0]!.x).toBe(2);
    expect(moveWidgetInViewport(canonical, 'notes', 0, 0, 0)).toBeNull();
    expect(moveWidgetInViewport(canonical, 'notes', 0, 0, 2, 1)).toBeNull();
    expect(moveWidgetInViewport([], 'notes', 0, 0, 2)).toBeNull();
  });
});

describe('resizing notes', () => {
  it.each([
    ['small', 1, 1],
    ['medium', 2, 1],
    ['large', 2, 2],
  ] as const)('uses %s dimensions while preserving a fitting position', (size, width, height) => {
    const canonical = getWorkbenchLayout();
    const resized = resizeWidget(canonical, 'notes', size)!;
    expect(resized[2]).toMatchObject({ x: 5, y: 1, width, height });
    expect(resized.slice(0, 2)).toEqual(canonical.slice(0, 2));
    expect(canonical).toEqual(DEFAULT_WORKBENCH_LAYOUT);
    assertFitsWithoutOverlap(resized);
  });
  it('finds the first empty rectangle if growth no longer fits at the current position', () => {
    const canonical = getWorkbenchLayout();
    canonical[2] = { id: 'notes', x: 6, y: 4, width: 1, height: 1 };
    const resized = resizeWidget(canonical, 'notes', 'large')!;
    expect(resized[2]).toMatchObject({ x: 0, y: 0, width: 2, height: 2 });
    assertFitsWithoutOverlap(resized);
    expect(canonical[2]).toMatchObject({ x: 6, y: 4, width: 1, height: 1 });
  });
  it('repositions growth that would collide, and rejects resizing fixed widgets', () => {
    const canonical = getWorkbenchLayout();
    canonical[2] = { id: 'notes', x: 1, y: 0, width: 1, height: 1 };
    expect(resizeWidget(canonical, 'notes', 'large')![2]).toMatchObject({ x: 0, y: 0 });
    expect(resizeWidget(canonical, 'clock', 'small')).toBeNull();
    expect(resizeWidget(canonical, 'search', 'large')).toBeNull();
    expect(resizeWidget([], 'notes', 'small')).toBeNull();
  });
  it('returns null if the occupied canonical grid cannot fit the requested size', () => {
    const occupied: WorkbenchLayoutItem[] = [
      { id: 'clock', x: 0, y: 0, width: 6, height: 5 },
      { id: 'notes', x: 6, y: 0, width: 1, height: 1 },
    ];
    const before = structuredClone(occupied);
    expect(resizeWidget(occupied, 'notes', 'large')).toBeNull();
    expect(occupied).toEqual(before);
  });
});

describe('adding and removing widgets', () => {
  it('adds a widget at its preferred default position without duplicating existing IDs', () => {
    const added = addWidget([], 'notes')!;
    expect(added).toEqual([DEFAULT_WORKBENCH_LAYOUT[2]]);
    const duplicate = addWidget(added, 'notes')!;
    expect(duplicate).toEqual(added);
    expect(duplicate).not.toBe(added);
    expect(duplicate[0]).not.toBe(added[0]);
  });
  it('finds the first free slot if the default position is occupied', () => {
    const canonical: WorkbenchLayoutItem[] = [{ id: 'clock', x: 4, y: 1, width: 3, height: 1 }];
    const added = addWidget(canonical, 'notes')!;
    expect(added[1]).toMatchObject({ id: 'notes', x: 0, y: 0, width: 2, height: 1 });
    assertFitsWithoutOverlap(added);
    expect(canonical).toHaveLength(1);
  });
  it('refuses an addition when the grid is full and removes only the requested widget', () => {
    const full: WorkbenchLayoutItem[] = [{ id: 'clock', x: 0, y: 0, width: 7, height: 5 }];
    expect(addWidget(full, 'search')).toBeNull();
    const canonical = getWorkbenchLayout();
    const remaining = removeWidget(canonical, 'notes');
    expect(remaining).toEqual(canonical.slice(0, 2));
    expect(canonical).toHaveLength(3);
    remaining[0]!.x = 0;
    expect(canonical[0]!.x).toBe(2);
    expect(removeWidget([], 'notes')).toEqual([]);
  });
});

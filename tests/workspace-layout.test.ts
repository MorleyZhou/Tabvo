import { describe, expect, it } from 'vitest';
import type { WidgetPlacement } from '../src/widget-system/contract';
import {
  addWidget,
  addWidgetInViewport,
  getWorkbenchLayout,
  GRID_COLUMNS,
  GRID_ROWS,
  moveWidget,
  moveWidgetInViewport,
  projectLayout,
  projectViewport,
  removeWidget,
  resizeWidget,
} from '../src/workspace/layout';

const initial: WidgetPlacement[] = [
  { instanceId: 'clock-1', x: 4, y: 0, width: 6, height: 2 },
  { instanceId: 'clock-2', x: 4, y: 2, width: 6, height: 2 },
  { instanceId: 'notes-1', x: 10, y: 2, width: 4, height: 2 },
];
const base = () => structuredClone(initial);
const note = (width = 4, height = 2): WidgetPlacement => ({
  instanceId: 'new-note',
  x: 10,
  y: 2,
  width,
  height,
});
const clocks = (count = 6): WidgetPlacement[] =>
  Array.from({ length: count }, (_, index) => ({
    instanceId: 'clock-' + index,
    x: (index % 2) * 6,
    y: Math.floor(index / 2) * 2,
    width: 6,
    height: 2,
  }));
const visibleIds = (layout: readonly WidgetPlacement[]) =>
  projectViewport(layout, 4)
    .layout.slice()
    .sort((left, right) => left.y - right.y || left.x - right.x)
    .map((item) => item.instanceId);
function assertFits(layout: readonly WidgetPlacement[], columns = GRID_COLUMNS, rows = GRID_ROWS) {
  const occupied = new Set<string>();
  for (const item of layout) {
    expect(item.x).toBeGreaterThanOrEqual(0);
    expect(item.y).toBeGreaterThanOrEqual(0);
    expect(item.x + item.width).toBeLessThanOrEqual(columns);
    expect(item.y + item.height).toBeLessThanOrEqual(rows);
    for (let y = item.y; y < item.y + item.height; y += 1) {
      for (let x = item.x; x < item.x + item.width; x += 1) {
        const cell = x + ':' + y;
        expect(occupied.has(cell), 'overlap at ' + cell).toBe(false);
        occupied.add(cell);
      }
    }
  }
}

describe('scrollable narrow viewport projection', () => {
  it('keeps ten rows when canonical widgets fit and returns independent records', () => {
    const canonical = base();
    const projected = projectViewport(canonical, 14);
    expect(projected).toEqual({ layout: canonical, rows: 10 });
    expect(projected.layout[0]).not.toBe(canonical[0]);
    expect(projectViewport([], 4)).toEqual({ layout: [], rows: 10 });
  });
  it('shows ten clocks from a canonical 14 × 10 layout on four columns without losing instances', () => {
    const canonical = clocks(10),
      before = structuredClone(canonical);
    assertFits(canonical);
    expect(() => projectLayout(canonical, 4)).toThrow(RangeError);
    const projected = projectViewport(canonical, 4);
    expect(projected.rows).toBe(20);
    expect(projected.layout.map((item) => item.instanceId)).toEqual(
      canonical.map((item) => item.instanceId),
    );
    expect(projected.layout.every((item) => item.width === 4 && item.height === 2)).toBe(true);
    assertFits(projected.layout, 4, 20);
    expect(canonical).toEqual(before);
    expect(moveWidgetInViewport(canonical, 'clock-0', 0, 18, 4)).toBeNull();
  });
  it('preserves a four-row unknown component alongside multiple wide instances', () => {
    const canonical: WidgetPlacement[] = [
      ...clocks(),
      { instanceId: 'unavailable-component', x: 0, y: 6, width: 4, height: 4 },
      { instanceId: 'wide-6', x: 4, y: 6, width: 6, height: 2 },
      { instanceId: 'wide-7', x: 4, y: 8, width: 6, height: 2 },
    ];
    assertFits(canonical);
    const before = structuredClone(canonical),
      projected = projectViewport(canonical, 4);
    expect(projected.rows).toBe(20);
    expect(projected.layout).toHaveLength(canonical.length);
    expect(
      projected.layout.find((item) => item.instanceId === 'unavailable-component'),
    ).toMatchObject({ width: 4, height: 4 });
    assertFits(projected.layout, 4, projected.rows);
    expect(canonical).toEqual(before);
  });
  it('handles a full canonical grid without exceeding its sum-of-heights bound', () => {
    const canonical: WidgetPlacement[] = Array.from({ length: 35 }, (_, index) => ({
      instanceId: 'cell-' + index,
      x: (index % 7) * 2,
      y: Math.floor(index / 7) * 2,
      width: 2,
      height: 2,
    }));
    const projected = projectViewport(canonical, 4);
    expect(projected.layout).toHaveLength(35);
    expect(projected.rows).toBe(36);
    expect(projected.rows).toBeLessThanOrEqual(
      GRID_ROWS + canonical.reduce((sum, item) => sum + item.height, 0),
    );
    assertFits(projected.layout, 4, projected.rows);
    assertFits(canonical);
  });
  it('rejects malformed dimensions and duplicates instead of hiding them through expansion', () => {
    for (const columns of [0, NaN, 1e308])
      expect(() => projectViewport(base(), columns)).toThrow(RangeError);
    for (const height of [Infinity, 1e308])
      expect(() => projectViewport([{ ...initial[0]!, height }], 4)).toThrow(RangeError);
    expect(() => projectViewport([initial[0]!, { ...initial[0]!, y: 4 }], 4)).toThrow(RangeError);
  });
});

describe('editing an expanded narrow viewport', () => {
  it('inserts a downward move while retaining every canonical size', () => {
    const canonical = clocks(),
      before = structuredClone(canonical);
    const moved = moveWidgetInViewport(canonical, 'clock-0', 0, 6, 4, 12)!;
    expect(visibleIds(moved)).toEqual([
      'clock-1',
      'clock-2',
      'clock-3',
      'clock-0',
      'clock-4',
      'clock-5',
    ]);
    expect(moved.every((item) => item.width === 6 && item.height === 2)).toBe(true);
    assertFits(moved);
    assertFits(projectViewport(moved, 4).layout, 4, 12);
    expect(canonical).toEqual(before);
  });
  it('repackages an upward move when preserving positions cannot reflect the new order', () => {
    const canonical = clocks(),
      before = structuredClone(canonical);
    const moved = moveWidgetInViewport(canonical, 'clock-4', 0, 0, 4, 12)!;
    expect(visibleIds(moved)).toEqual([
      'clock-4',
      'clock-0',
      'clock-1',
      'clock-2',
      'clock-3',
      'clock-5',
    ]);
    expect(
      projectViewport(moved, 4).layout.find((item) => item.instanceId === 'clock-4'),
    ).toMatchObject({ x: 0, y: 0 });
    expect(moved.map((item) => item.instanceId).sort()).toEqual(
      canonical.map((item) => item.instanceId).sort(),
    );
    assertFits(moved);
    expect(canonical).toEqual(before);
  });
  it.each([0, 6, 12])(
    'inserts a gallery item at visual row %i without changing canonical positions unnecessarily',
    (row) => {
      const canonical = clocks(),
        before = structuredClone(canonical);
      const added = addWidgetInViewport(
        canonical,
        { instanceId: 'new-clock', x: 0, y: 0, width: 6, height: 2 },
        0,
        row,
        4,
        12,
      )!;
      const expected = canonical.map((item) => item.instanceId);
      expected.splice(row / 2, 0, 'new-clock');
      expect(visibleIds(added)).toEqual(expected);
      expect(added.find((item) => item.instanceId === 'new-clock')).toMatchObject({
        width: 6,
        height: 2,
      });
      if (row > 0)
        expect(
          added
            .filter((item) => item.instanceId !== 'new-clock')
            .sort((a, b) => a.instanceId.localeCompare(b.instanceId)),
        ).toEqual(before);
      expect(projectViewport(added, 4).rows).toBe(14);
      assertFits(added);
      expect(canonical).toEqual(before);
    },
  );
  it('keeps unknown placeholders and mixed canonical widths during long-grid editing', () => {
    const canonical = clocks();
    canonical[1] = { ...canonical[1]!, width: 8 };
    canonical.push({ instanceId: 'unavailable-reader', x: 12, y: 2, width: 2, height: 4 });
    const before = structuredClone(canonical),
      viewport = projectViewport(canonical, 4);
    const moved = moveWidgetInViewport(
      canonical,
      'clock-0',
      0,
      viewport.rows - 2,
      4,
      viewport.rows,
    )!;
    expect(moved.map((item) => [item.instanceId, item.width, item.height]).sort()).toEqual(
      before.map((item) => [item.instanceId, item.width, item.height]).sort(),
    );
    expect(visibleIds(moved).at(-1)).toBe('clock-0');
    assertFits(moved);
    expect(canonical).toEqual(before);
  });
  it('rejects a new item whose canonical rectangle cannot fit, and returns an independent no-op', () => {
    const canonical = clocks(),
      before = structuredClone(canonical);
    expect(
      addWidgetInViewport(
        canonical,
        { instanceId: 'too-large', x: 0, y: 0, width: 14, height: 6 },
        0,
        12,
        4,
        12,
      ),
    ).toBeNull();
    expect(moveWidgetInViewport(canonical, 'missing', 0, 6, 4, 12)).toBeNull();
    expect(moveWidgetInViewport(canonical, 'clock-0', NaN, 6, 4, 12)).toBeNull();
    const noOp = moveWidgetInViewport(canonical, 'clock-0', 0, 0, 4, 12)!;
    expect(noOp).toEqual(canonical);
    expect(noOp[0]).not.toBe(canonical[0]);
    expect(canonical).toEqual(before);
  });
});

describe('component-independent layout geometry', () => {
  it('uses a 14 × 10 grid and leaves default state selection to the catalog', () => {
    expect([GRID_COLUMNS, GRID_ROWS]).toEqual([14, 10]);
    expect(getWorkbenchLayout()).toEqual([]);
    const copy = getWorkbenchLayout(initial);
    copy[0] = { ...copy[0]!, x: 0 };
    expect(initial[0]!.x).toBe(4);
  });
  it('accepts multiple instances and unavailable component IDs without an allowlist', () => {
    const layout = [
      ...base(),
      { instanceId: 'future.rss-instance', x: 0, y: 8, width: 2, height: 2 },
    ];
    expect(projectLayout(layout)).toEqual(layout);
    expect(removeWidget(layout, 'clock-1').map((item) => item.instanceId)).toEqual([
      'clock-2',
      'notes-1',
      'future.rss-instance',
    ]);
    expect(layout).toHaveLength(4);
  });
  it('projects mobile widths without mutating canonical dimensions or source records', () => {
    const layout = base();
    expect(projectLayout(layout, 4)).toEqual([
      { instanceId: 'clock-1', x: 0, y: 0, width: 4, height: 2 },
      { instanceId: 'clock-2', x: 0, y: 2, width: 4, height: 2 },
      { instanceId: 'notes-1', x: 0, y: 4, width: 4, height: 2 },
    ]);
    expect(layout).toEqual(initial);
    expect(projectLayout(layout)[0]).not.toBe(layout[0]);
    const ten = projectLayout(layout, 10);
    expect(ten.slice(0, 2)).toEqual(layout.slice(0, 2));
    expect(ten[2]).toMatchObject({ x: 0, y: 0 });
    assertFits(ten, 10);
  });
  it('compacts only the viewport when preserved positions fragment a narrow grid', () => {
    const layout: WidgetPlacement[] = [
      { instanceId: 'a', x: 0, y: 2, width: 6, height: 2 },
      { instanceId: 'b', x: 0, y: 6, width: 6, height: 2 },
      { instanceId: 'c', x: 8, y: 0, width: 4, height: 4 },
    ];
    const before = structuredClone(layout),
      projected = projectLayout(layout, 4);
    expect(projected.map((item) => [item.x, item.y])).toEqual([
      [0, 0],
      [0, 2],
      [0, 4],
    ]);
    assertFits(projected, 4);
    expect(layout).toEqual(before);
  });
  it('fails explicitly instead of dropping widgets or accepting duplicate instances', () => {
    expect(() => projectLayout(base(), 4, 2)).toThrow(RangeError);
    expect(() => projectLayout([initial[0]!, { ...initial[0]!, y: 4 }])).toThrow(RangeError);
    expect(() => projectLayout(base(), 0)).toThrow(RangeError);
    expect(() => projectLayout([{ ...initial[0]!, width: NaN }])).toThrow(RangeError);
  });
  it('places a 1 × 1 compact beside a 4 × 4 widget using the same fine-grid cells', () => {
    const widget: WidgetPlacement = { instanceId: 'widget', x: 0, y: 0, width: 4, height: 4 };
    const compact: WidgetPlacement = { instanceId: 'compact', x: 4, y: 0, width: 1, height: 1 };
    const combined = addWidget([widget], compact)!;
    expect(combined).toEqual([widget, compact]);
    expect(projectLayout(combined, 5)).toEqual(combined);
    const fineDrop = moveWidget(combined, 'compact', 4.2, 1.2)!;
    expect(fineDrop[1]).toMatchObject({ x: 4, y: 1, width: 1, height: 1 });
    expect(moveWidget(fineDrop, 'compact', 3, 1)).toBeNull();
    assertFits(fineDrop);
    expect(combined).toEqual([widget, compact]);
  });
  it('accepts a base-size widget at an odd cell without rounding to the old coarse grid', () => {
    const added = addWidgetInViewport(
      [],
      { instanceId: 'compact', x: 0, y: 0, width: 1, height: 1 },
      1.2,
      3.2,
      14,
    )!;
    expect(added).toEqual([{ instanceId: 'compact', x: 1, y: 3, width: 1, height: 1 }]);
    assertFits(added);
  });
});

describe('moving individual instances', () => {
  it('clamps finite drops and snaps to fine cells while preserving the other clock', () => {
    const layout = base(),
      moved = moveWidget(layout, 'clock-1', 100, 100)!;
    expect(moved[0]).toMatchObject({ x: 8, y: 8 });
    expect(moved[1]).toEqual(layout[1]);
    expect(moveWidget(layout, 'notes-1', 10.4, 7.6)![2]).toMatchObject({ x: 10, y: 8 });
    expect(moveWidget(layout, 'notes-1', NaN, 0)).toBeNull();
    expect(moveWidget(layout, 'notes-1', Infinity, 0)).toBeNull();
    expect(moveWidget(layout, 'missing', 0, 0)).toBeNull();
    expect(moveWidget(layout, 'clock-1', 0, 0, 4)).toBeNull();
    expect(layout).toEqual(initial);
    assertFits(moved);
  });
  it('rejects collisions while allowing rectangles to touch', () => {
    expect(moveWidget(base(), 'notes-1', 4, 0)).toBeNull();
    expect(moveWidget(base(), 'notes-1', 10, 2)).toEqual(initial);
    expect(moveWidget(base(), 'clock-1', 0, 0)).not.toBeNull();
    expect(moveWidgetInViewport(base(), 'clock-1', 0, 0, 10)).toBeNull();
  });
  it('rebases accepted mobile edits without persisting clamped widths', () => {
    const layout = base(),
      visible = projectLayout(layout, 4);
    const moved = moveWidgetInViewport(layout, 'clock-1', 0, 6, 4)!;
    expect(moved[0]).toMatchObject({ x: 0, y: 6, width: 6 });
    expect(projectLayout(moved, 4).filter((item) => item.instanceId !== 'clock-1')).toEqual(
      visible.filter((item) => item.instanceId !== 'clock-1'),
    );
    assertFits(moved);
    assertFits(projectLayout(moved, 4), 4);
    expect(layout).toEqual(initial);
    expect(moveWidgetInViewport(layout, 'clock-1', 0, 4, 4)).toBeNull();
    expect(moveWidgetInViewport(layout, 'notes-1', 0, 0, 0)).toBeNull();
  });
});

describe('catalog-supplied size geometry', () => {
  it.each([
    [1, 1],
    [2, 2],
    [4, 2],
    [4, 4],
    [8, 2],
  ])('uses arbitrary %i × %i sizes without type switches', (columns, rows) => {
    const layout = base(),
      resized = resizeWidget(layout, 'notes-1', { columns, rows })!;
    expect(resized[2]).toMatchObject({ width: columns, height: rows });
    expect(resized.slice(0, 2)).toEqual(layout.slice(0, 2));
    assertFits(resized);
    expect(layout).toEqual(initial);
  });
  it('finds free space when growth at the current position overflows', () => {
    const layout = base();
    layout[2] = { ...layout[2]!, x: 12, y: 8, width: 2, height: 2 };
    expect(resizeWidget(layout, 'notes-1', { columns: 4, rows: 4 })![2]).toMatchObject({
      x: 0,
      y: 0,
    });
    expect(resizeWidget(layout, 'missing', { columns: 2, rows: 2 })).toBeNull();
    expect(resizeWidget(layout, 'clock-1', { columns: 0, rows: 2 })).toBeNull();
    expect(resizeWidget(layout, 'clock-1', { columns: 1.5, rows: 2 })).toBeNull();
  });
  it('keeps other instances fixed when no requested rectangle fits', () => {
    const layout: WidgetPlacement[] = [
      { instanceId: 'large', x: 0, y: 0, width: 12, height: 10 },
      { instanceId: 'small', x: 12, y: 0, width: 2, height: 2 },
    ];
    const before = structuredClone(layout);
    expect(resizeWidget(layout, 'small', { columns: 4, rows: 4 })).toBeNull();
    expect(layout).toEqual(before);
  });
});

describe('adding and removing placements', () => {
  it('retains a free preferred position or finds the first free rectangle', () => {
    expect(addWidget([], note())).toEqual([note()]);
    const layout: WidgetPlacement[] = [{ instanceId: 'occupant', x: 8, y: 2, width: 6, height: 2 }];
    expect(addWidget(layout, note())![1]).toMatchObject({ x: 0, y: 0 });
    expect(addWidget(layout, { ...note(), instanceId: 'occupant' })).toBeNull();
    expect(layout).toHaveLength(1);
  });
  it('uses a remaining fine cell without requiring a larger default size', () => {
    const occupied: WidgetPlacement[] = [
      { instanceId: 'a', x: 0, y: 0, width: 13, height: 10 },
      { instanceId: 'b', x: 13, y: 0, width: 1, height: 9 },
    ];
    expect(addWidget(occupied, note(1, 1))![2]).toMatchObject({ x: 13, y: 9 });
    expect(addWidget(occupied, note(2, 1))).toBeNull();
    expect(addWidget([], note(0, 1))).toBeNull();
  });
  it('uses visible drop collisions and preserves canonical mobile widths', () => {
    const layout = base().slice(0, 2);
    expect(addWidgetInViewport(layout, note(), 0, 2, 4)).toBeNull();
    const added = addWidgetInViewport(layout, note(4, 4), 0, 6, 4)!;
    expect(added[2]).toMatchObject({ x: 0, y: 6, width: 4, height: 4 });
    expect(added.slice(0, 2).every((item) => item.width === 6)).toBe(true);
    assertFits(added);
    assertFits(projectLayout(added, 4), 4);
    expect(layout).toEqual(initial.slice(0, 2));
  });
  it('clamps drops and rejects duplicate or invalid targets', () => {
    expect(addWidgetInViewport([], initial[0]!, 100, 100, 4)![0]).toMatchObject({
      x: 0,
      y: 8,
      width: 6,
    });
    expect(addWidgetInViewport(base(), initial[0]!, 0, 8, 14)).toBeNull();
    expect(addWidgetInViewport([], note(4, 4), 0, 0, 4, 2)).toBeNull();
    expect(addWidgetInViewport([], note(), NaN, 0, 14)).toBeNull();
    expect(addWidgetInViewport([], note(), 0, 0, 0)).toBeNull();
    const removed = removeWidget(base(), 'clock-1');
    expect(removed.map((item) => item.instanceId)).toEqual(['clock-2', 'notes-1']);
    expect(removed[0]).not.toBe(initial[1]);
  });
});

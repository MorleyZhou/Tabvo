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
  { instanceId: 'clock-1', x: 2, y: 0, width: 3, height: 1 },
  { instanceId: 'clock-2', x: 2, y: 1, width: 3, height: 1 },
  { instanceId: 'notes-1', x: 5, y: 1, width: 2, height: 1 },
];
const base = () => structuredClone(initial);
const note = (width = 2, height = 1): WidgetPlacement => ({
  instanceId: 'new-note',
  x: 5,
  y: 1,
  width,
  height,
});

describe('scrollable narrow viewport projection', () => {
  it('keeps five rows when the canonical widgets fit and returns independent records', () => {
    const canonical = base();
    const projected = projectViewport(canonical, 7);
    expect(projected).toEqual({ layout: canonical, rows: 5 });
    expect(projected.layout[0]).not.toBe(canonical[0]);
    expect(projectViewport([], 2)).toEqual({ layout: [], rows: 5 });
  });

  it('shows ten clocks from a valid canonical 7 × 5 layout on two columns without losing instances', () => {
    const canonical: WidgetPlacement[] = Array.from({ length: 10 }, (_, index) => ({
      instanceId: `clock-${index}`,
      x: (index % 2) * 3,
      y: Math.floor(index / 2),
      width: 3,
      height: 1,
    }));
    assertFits(canonical);
    const before = structuredClone(canonical);
    expect(() => projectLayout(canonical, 2)).toThrow(RangeError);
    const projected = projectViewport(canonical, 2);
    expect(projected.rows).toBe(10);
    expect(projected.layout.map((item) => item.instanceId)).toEqual(
      canonical.map((item) => item.instanceId),
    );
    expect(projected.layout.every((item) => item.width === 2)).toBe(true);
    assertFits(projected.layout, 2, projected.rows);
    expect(canonical).toEqual(before);
    expect(canonical.every((item) => item.width === 3 && item.y < 5)).toBe(true);
    // Editing constraints remain the canonical grid even though display has ten rows.
    expect(moveWidgetInViewport(canonical, 'clock-0', 0, 9, 2)).toBeNull();
  });

  it('preserves a two-row unknown component alongside multiple wide instances', () => {
    const canonical: WidgetPlacement[] = [
      ...Array.from({ length: 6 }, (_, index) => ({
        instanceId: `wide-${index}`,
        x: (index % 2) * 3,
        y: Math.floor(index / 2),
        width: 3,
        height: 1,
      })),
      { instanceId: 'unavailable-component', x: 0, y: 3, width: 2, height: 2 },
      { instanceId: 'wide-6', x: 2, y: 3, width: 3, height: 1 },
      { instanceId: 'wide-7', x: 2, y: 4, width: 3, height: 1 },
    ];
    assertFits(canonical);
    const before = structuredClone(canonical);
    const projected = projectViewport(canonical, 2);
    expect(projected.rows).toBe(10);
    expect(projected.layout).toHaveLength(canonical.length);
    expect(
      projected.layout.find((item) => item.instanceId === 'unavailable-component'),
    ).toMatchObject({ width: 2, height: 2 });
    assertFits(projected.layout, 2, projected.rows);
    expect(canonical).toEqual(before);
  });

  it('handles a full canonical grid without exceeding the sum-of-heights bound', () => {
    const canonical: WidgetPlacement[] = Array.from({ length: 35 }, (_, index) => ({
      instanceId: `cell-${index}`,
      x: index % 7,
      y: Math.floor(index / 7),
      width: 1,
      height: 1,
    }));
    const projected = projectViewport(canonical, 2);
    expect(projected.layout).toHaveLength(35);
    expect(projected.rows).toBe(18);
    expect(projected.rows).toBeLessThanOrEqual(
      5 + canonical.reduce((sum, item) => sum + item.height, 0),
    );
    assertFits(projected.layout, 2, projected.rows);
    assertFits(canonical);
  });

  it('rejects malformed layouts and viewport dimensions instead of hiding them through expansion', () => {
    expect(() => projectViewport(base(), 0)).toThrow(RangeError);
    expect(() => projectViewport(base(), NaN)).toThrow(RangeError);
    expect(() => projectViewport(base(), 1e308)).toThrow(RangeError);
    expect(() => projectViewport([{ ...initial[0]!, height: Infinity }], 2)).toThrow(RangeError);
    expect(() => projectViewport([{ ...initial[0]!, height: 1e308 }], 2)).toThrow(RangeError);
    expect(() => projectViewport([initial[0]!, { ...initial[0]!, y: 2 }], 2)).toThrow(RangeError);
  });
});

describe('editing an expanded narrow viewport', () => {
  const clocks = (): WidgetPlacement[] =>
    Array.from({ length: 6 }, (_, index) => ({
      instanceId: `clock-${index}`,
      x: (index % 2) * 3,
      y: Math.floor(index / 2),
      width: 3,
      height: 1,
    }));
  const visibleIds = (layout: readonly WidgetPlacement[]) =>
    projectViewport(layout, 2)
      .layout.slice()
      .sort((left, right) => left.y - right.y || left.x - right.x)
      .map((item) => item.instanceId);

  it('moves down onto an occupied visible row by insertion while retaining every canonical size', () => {
    const canonical = clocks(),
      before = structuredClone(canonical);
    const moved = moveWidgetInViewport(canonical, 'clock-0', 0, 3, 2, 6)!;
    expect(visibleIds(moved)).toEqual([
      'clock-1',
      'clock-2',
      'clock-3',
      'clock-0',
      'clock-4',
      'clock-5',
    ]);
    expect(moved.every((item) => item.width === 3 && item.height === 1)).toBe(true);
    assertFits(moved);
    assertFits(projectViewport(moved, 2).layout, 2, 6);
    expect(canonical).toEqual(before);
  });

  it('repackages an upward move only when preserving the original positions cannot reflect it', () => {
    const canonical = clocks(),
      before = structuredClone(canonical);
    const moved = moveWidgetInViewport(canonical, 'clock-4', 0, 0, 2, 6)!;
    expect(visibleIds(moved)).toEqual([
      'clock-4',
      'clock-0',
      'clock-1',
      'clock-2',
      'clock-3',
      'clock-5',
    ]);
    expect(
      projectViewport(moved, 2).layout.find((item) => item.instanceId === 'clock-4'),
    ).toMatchObject({ x: 0, y: 0 });
    expect(moved.map((item) => item.instanceId).sort()).toEqual(
      canonical.map((item) => item.instanceId).sort(),
    );
    assertFits(moved);
    expect(canonical).toEqual(before);
  });

  it.each([0, 3, 6])(
    'inserts a gallery item at visual row %i while preserving existing canonical positions when possible',
    (row) => {
      const canonical = clocks(),
        before = structuredClone(canonical);
      const added = addWidgetInViewport(
        canonical,
        { instanceId: 'new-clock', x: 0, y: 0, width: 3, height: 1 },
        0,
        row,
        2,
        6,
      )!;
      const expected = canonical.map((item) => item.instanceId);
      expected.splice(row, 0, 'new-clock');
      expect(visibleIds(added)).toEqual(expected);
      expect(added.find((item) => item.instanceId === 'new-clock')).toMatchObject({
        width: 3,
        height: 1,
      });
      if (row > 0)
        expect(
          added
            .filter((item) => item.instanceId !== 'new-clock')
            .sort((left, right) => left.instanceId.localeCompare(right.instanceId)),
        ).toEqual(before);
      expect(projectViewport(added, 2).rows).toBe(7);
      assertFits(added);
      expect(canonical).toEqual(before);
    },
  );

  it('keeps unknown placeholders and mixed canonical widths during long-grid editing', () => {
    const canonical = clocks();
    canonical[1] = { ...canonical[1]!, width: 4 };
    canonical.push({ instanceId: 'unavailable-reader', x: 6, y: 1, width: 1, height: 2 });
    const before = structuredClone(canonical),
      viewport = projectViewport(canonical, 2);
    const moved = moveWidgetInViewport(
      canonical,
      'clock-0',
      0,
      viewport.rows - 1,
      2,
      viewport.rows,
    )!;
    expect(moved.map((item) => [item.instanceId, item.width, item.height]).sort()).toEqual(
      before.map((item) => [item.instanceId, item.width, item.height]).sort(),
    );
    expect(visibleIds(moved).at(-1)).toBe('clock-0');
    assertFits(moved);
    expect(canonical).toEqual(before);
  });

  it('rejects a new item when its original canonical dimensions cannot fit the remaining grid', () => {
    const canonical = clocks(),
      before = structuredClone(canonical);
    expect(
      addWidgetInViewport(
        canonical,
        { instanceId: 'too-large', x: 0, y: 0, width: 7, height: 3 },
        0,
        6,
        2,
        6,
      ),
    ).toBeNull();
    expect(moveWidgetInViewport(canonical, 'missing', 0, 3, 2, 6)).toBeNull();
    expect(moveWidgetInViewport(canonical, 'clock-0', NaN, 3, 2, 6)).toBeNull();
    const noOp = moveWidgetInViewport(canonical, 'clock-0', 0, 0, 2, 6)!;
    expect(noOp).toEqual(canonical);
    expect(noOp[0]).not.toBe(canonical[0]);
    expect(canonical).toEqual(before);
  });
});

function assertFits(layout: readonly WidgetPlacement[], columns = 7, rows = 5) {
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

describe('component-independent layout geometry', () => {
  it('uses a 7 × 5 grid and leaves default state selection to the catalog', () => {
    expect([GRID_COLUMNS, GRID_ROWS]).toEqual([7, 5]);
    expect(getWorkbenchLayout()).toEqual([]);
    const copy = getWorkbenchLayout(initial);
    copy[0] = { ...copy[0]!, x: 0 };
    expect(initial[0]!.x).toBe(2);
  });
  it('accepts multiple instances and unavailable component IDs without a type allowlist', () => {
    const layout = [
      ...base(),
      { instanceId: 'future.rss-instance', x: 0, y: 4, width: 1, height: 1 },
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
    expect(projectLayout(layout, 2)).toEqual([
      { instanceId: 'clock-1', x: 0, y: 0, width: 2, height: 1 },
      { instanceId: 'clock-2', x: 0, y: 1, width: 2, height: 1 },
      { instanceId: 'notes-1', x: 0, y: 2, width: 2, height: 1 },
    ]);
    expect(layout).toEqual(initial);
    expect(projectLayout(layout)[0]).not.toBe(layout[0]);
    const five = projectLayout(layout, 5);
    expect(five.slice(0, 2)).toEqual(layout.slice(0, 2));
    expect(five[2]).toMatchObject({ x: 0, y: 0 });
    assertFits(five, 5);
  });
  it('compacts only the viewport when preserved positions fragment a narrow grid', () => {
    const layout: WidgetPlacement[] = [
      { instanceId: 'a', x: 0, y: 1, width: 3, height: 1 },
      { instanceId: 'b', x: 0, y: 3, width: 3, height: 1 },
      { instanceId: 'c', x: 4, y: 0, width: 2, height: 2 },
    ];
    const before = structuredClone(layout);
    const projected = projectLayout(layout, 2);
    expect(projected.map((item) => [item.x, item.y])).toEqual([
      [0, 0],
      [0, 1],
      [0, 2],
    ]);
    assertFits(projected, 2);
    expect(layout).toEqual(before);
  });
  it('fails explicitly rather than dropping widgets or accepting duplicate instances', () => {
    expect(() => projectLayout(base(), 2, 1)).toThrow(RangeError);
    expect(() => projectLayout([initial[0]!, { ...initial[0]!, y: 2 }])).toThrow(RangeError);
    expect(() => projectLayout(base(), 0)).toThrow(RangeError);
    expect(() => projectLayout([{ ...initial[0]!, width: NaN }])).toThrow(RangeError);
  });
});

describe('moving individual instances', () => {
  it('clamps and snaps finite drops while preserving the other clock', () => {
    const layout = base();
    const moved = moveWidget(layout, 'clock-1', 100, 100)!;
    expect(moved[0]).toMatchObject({ x: 4, y: 4 });
    expect(moved[1]).toEqual(layout[1]);
    expect(moveWidget(layout, 'notes-1', 5.4, 3.6)![2]).toMatchObject({ x: 5, y: 4 });
    expect(moveWidget(layout, 'notes-1', NaN, 0)).toBeNull();
    expect(moveWidget(layout, 'notes-1', Infinity, 0)).toBeNull();
    expect(moveWidget(layout, 'missing', 0, 0)).toBeNull();
    expect(moveWidget(layout, 'clock-1', 0, 0, 2)).toBeNull();
    expect(layout).toEqual(initial);
    assertFits(moved);
  });
  it('rejects collisions while allowing rectangles to touch', () => {
    expect(moveWidget(base(), 'notes-1', 2, 0)).toBeNull();
    expect(moveWidget(base(), 'notes-1', 5, 1)).toEqual(initial);
    expect(moveWidget(base(), 'clock-1', 0, 0)).not.toBeNull();
    expect(moveWidgetInViewport(base(), 'clock-1', 0, 0, 5)).toBeNull();
  });
  it('rebases accepted mobile edits without persisting clamped widths', () => {
    const layout = base();
    const visible = projectLayout(layout, 2);
    const moved = moveWidgetInViewport(layout, 'clock-1', 0, 3, 2)!;
    expect(moved[0]).toMatchObject({ x: 0, y: 3, width: 3 });
    expect(projectLayout(moved, 2).filter((item) => item.instanceId !== 'clock-1')).toEqual(
      visible.filter((item) => item.instanceId !== 'clock-1'),
    );
    assertFits(moved);
    assertFits(projectLayout(moved, 2), 2);
    expect(layout).toEqual(initial);
    expect(moveWidgetInViewport(layout, 'clock-1', 0, 2, 2)).toBeNull();
    expect(moveWidgetInViewport(layout, 'notes-1', 0, 0, 0)).toBeNull();
  });
});

describe('catalog-supplied preset geometry', () => {
  it.each([
    [1, 1],
    [2, 1],
    [2, 2],
    [4, 1],
  ])('uses arbitrary %i × %i presets without type switches', (columns, rows) => {
    const layout = base();
    const resized = resizeWidget(layout, 'notes-1', { columns, rows })!;
    expect(resized[2]).toMatchObject({ width: columns, height: rows });
    expect(resized.slice(0, 2)).toEqual(layout.slice(0, 2));
    assertFits(resized);
    expect(layout).toEqual(initial);
  });
  it('finds free space when growth at the current position overflows', () => {
    const layout = base();
    layout[2] = { ...layout[2]!, x: 6, y: 4, width: 1, height: 1 };
    expect(resizeWidget(layout, 'notes-1', { columns: 2, rows: 2 })![2]).toMatchObject({
      x: 0,
      y: 0,
    });
    expect(resizeWidget(layout, 'missing', { columns: 1, rows: 1 })).toBeNull();
    expect(resizeWidget(layout, 'clock-1', { columns: 0, rows: 1 })).toBeNull();
    expect(resizeWidget(layout, 'clock-1', { columns: 1.5, rows: 1 })).toBeNull();
  });
  it('does not move other instances when no requested rectangle fits', () => {
    const layout: WidgetPlacement[] = [
      { instanceId: 'large', x: 0, y: 0, width: 6, height: 5 },
      { instanceId: 'small', x: 6, y: 0, width: 1, height: 1 },
    ];
    const before = structuredClone(layout);
    expect(resizeWidget(layout, 'small', { columns: 2, rows: 2 })).toBeNull();
    expect(layout).toEqual(before);
  });
});

describe('adding and removing placements', () => {
  it('retains a free preferred position, otherwise finds the first free rectangle', () => {
    expect(addWidget([], note())).toEqual([note()]);
    const layout: WidgetPlacement[] = [{ instanceId: 'occupant', x: 4, y: 1, width: 3, height: 1 }];
    expect(addWidget(layout, note())![1]).toMatchObject({ x: 0, y: 0 });
    expect(addWidget(layout, { ...note(), instanceId: 'occupant' })).toBeNull();
    expect(layout).toHaveLength(1);
  });
  it('can use a remaining cell without requiring a larger default preset', () => {
    const occupied: WidgetPlacement[] = [
      { instanceId: 'a', x: 0, y: 0, width: 6, height: 5 },
      { instanceId: 'b', x: 6, y: 0, width: 1, height: 4 },
    ];
    expect(addWidget(occupied, note(1, 1))![2]).toMatchObject({ x: 6, y: 4 });
    expect(addWidget(occupied, note(2, 1))).toBeNull();
    expect(addWidget([], note(0, 1))).toBeNull();
  });
  it('uses visible drop collisions and preserves canonical mobile widths', () => {
    const layout = base().slice(0, 2);
    expect(addWidgetInViewport(layout, note(), 0, 1, 2)).toBeNull();
    const added = addWidgetInViewport(layout, note(2, 2), 0, 3, 2)!;
    expect(added[2]).toMatchObject({ x: 0, y: 3, width: 2, height: 2 });
    expect(added.slice(0, 2).every((item) => item.width === 3)).toBe(true);
    assertFits(added);
    assertFits(projectLayout(added, 2), 2);
    expect(layout).toEqual(initial.slice(0, 2));
  });
  it('clamps drops and rejects duplicate or invalid targets', () => {
    expect(addWidgetInViewport([], initial[0]!, 100, 100, 2)![0]).toMatchObject({
      x: 0,
      y: 4,
      width: 3,
    });
    expect(addWidgetInViewport(base(), initial[0]!, 0, 4, 7)).toBeNull();
    expect(addWidgetInViewport([], note(2, 2), 0, 0, 2, 1)).toBeNull();
    expect(addWidgetInViewport([], note(), NaN, 0, 7)).toBeNull();
    expect(addWidgetInViewport([], note(), 0, 0, 0)).toBeNull();
    const removed = removeWidget(base(), 'clock-1');
    expect(removed.map((item) => item.instanceId)).toEqual(['clock-2', 'notes-1']);
    expect(removed[0]).not.toBe(initial[1]);
  });
});

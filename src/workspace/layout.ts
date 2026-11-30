import type { WorkbenchLayoutItem } from '../data/types';

export const GRID_COLUMNS = 7;
export const GRID_ROWS = 5;

export const DEFAULT_WORKBENCH_LAYOUT: readonly Readonly<WorkbenchLayoutItem>[] = Object.freeze([
  Object.freeze({ id: 'clock', x: 2, y: 0, width: 3, height: 1 }),
  Object.freeze({ id: 'search', x: 2, y: 1, width: 3, height: 1 }),
  Object.freeze({ id: 'notes', x: 5, y: 1, width: 2, height: 1 }),
]);

type WidgetId = WorkbenchLayoutItem['id'];
type WidgetSize = 'small' | 'medium' | 'large';
type Layout = readonly WorkbenchLayoutItem[];

export function getWorkbenchLayout(value?: Layout): WorkbenchLayoutItem[] {
  return (value ?? DEFAULT_WORKBENCH_LAYOUT).map((item) => ({ ...item }));
}

function validGrid(columns: number, rows: number): boolean {
  return Number.isInteger(columns) && columns > 0 && Number.isInteger(rows) && rows > 0;
}

function intersects(a: WorkbenchLayoutItem, b: WorkbenchLayoutItem): boolean {
  return a.x < b.x + b.width && a.x + a.width > b.x && a.y < b.y + b.height && a.y + a.height > b.y;
}

function fits(item: WorkbenchLayoutItem, others: Layout, columns: number, rows: number): boolean {
  return (
    [item.x, item.y, item.width, item.height].every(Number.isInteger) &&
    item.x >= 0 &&
    item.y >= 0 &&
    item.width > 0 &&
    item.height > 0 &&
    item.x + item.width <= columns &&
    item.y + item.height <= rows &&
    !others.some((other) => intersects(item, other))
  );
}

function firstFree(
  item: WorkbenchLayoutItem,
  others: Layout,
  columns: number,
  rows: number,
): WorkbenchLayoutItem | null {
  if (item.width < 1 || item.height < 1 || item.width > columns || item.height > rows) return null;
  for (let y = 0; y <= rows - item.height; y += 1) {
    for (let x = 0; x <= columns - item.width; x += 1) {
      const candidate = { ...item, x, y };
      if (fits(candidate, others, columns, rows)) return candidate;
    }
  }
  return null;
}

/**
 * Viewport projection only: do not save its clamped widths into canonical data.
 * Preserve usable original positions, otherwise scan empty cells row by row.
 * If preserved positions fragment a narrow grid, compact in memory so no widget
 * disappears. An intrinsically too-small viewport fails explicitly.
 */
export function projectLayout(
  layout: Layout,
  columns = GRID_COLUMNS,
  rows = GRID_ROWS,
): WorkbenchLayoutItem[] {
  if (!validGrid(columns, rows)) throw new RangeError('Grid dimensions must be positive integers.');
  const source = layout.map((item) => ({ ...item, width: Math.min(item.width, columns) }));
  const seen = new Set<WidgetId>();
  for (const item of source) {
    if (
      !DEFAULT_WORKBENCH_LAYOUT.some((widget) => widget.id === item.id) ||
      seen.has(item.id) ||
      !Number.isInteger(item.width) ||
      !Number.isInteger(item.height) ||
      item.width < 1 ||
      item.height < 1
    ) {
      throw new RangeError('Invalid workbench layout.');
    }
    seen.add(item.id);
  }
  const projected: WorkbenchLayoutItem[] = [];
  for (const item of source) {
    const candidate = fits(item, projected, columns, rows)
      ? { ...item }
      : firstFree(item, projected, columns, rows);
    if (!candidate) {
      // The canonical layout is untouched. Repacking only this viewport avoids
      // fragmentation such as full-width widgets in alternating mobile rows.
      const compacted: WorkbenchLayoutItem[] = [];
      for (const compactItem of source) {
        const free = firstFree(compactItem, compacted, columns, rows);
        if (!free)
          throw new RangeError('The viewport grid has no room for every workbench widget.');
        compacted.push(free);
      }
      return compacted;
    }
    projected.push(candidate);
  }
  return projected;
}

export function moveWidget(
  layout: Layout,
  id: WidgetId,
  x: number,
  y: number,
  columns = GRID_COLUMNS,
  rows = GRID_ROWS,
): WorkbenchLayoutItem[] | null {
  if (!validGrid(columns, rows) || !Number.isFinite(x) || !Number.isFinite(y)) return null;
  const index = layout.findIndex((item) => item.id === id);
  const current = layout[index];
  if (!current || current.width > columns || current.height > rows) return null;
  const candidate = {
    ...current,
    x: Math.max(0, Math.min(columns - current.width, Math.round(x))),
    y: Math.max(0, Math.min(rows - current.height, Math.round(y))),
  };
  if (
    !fits(
      candidate,
      layout.filter((_, itemIndex) => itemIndex !== index),
      columns,
      rows,
    )
  )
    return null;
  return layout.map((item, itemIndex) => (itemIndex === index ? candidate : { ...item }));
}

/**
 * An explicit edit acts on the cells the user can see. Accepted edits rebase all
 * visible positions into the global layout, while retaining canonical sizes.
 * Merely calling projectLayout for a viewport resize never performs this rebase.
 */
export function moveWidgetInViewport(
  layout: Layout,
  id: WidgetId,
  x: number,
  y: number,
  columns: number,
  rows = GRID_ROWS,
): WorkbenchLayoutItem[] | null {
  if (!validGrid(columns, rows)) return null;
  let projected: WorkbenchLayoutItem[];
  try {
    projected = projectLayout(layout, columns, rows);
  } catch (error) {
    if (error instanceof RangeError) return null;
    throw error;
  }
  const moved = moveWidget(projected, id, x, y, columns, rows);
  if (!moved) return null;
  const positions = new Map(moved.map((item) => [item.id, item]));
  const canonical = layout.map((item) => {
    const position = positions.get(item.id)!;
    return { ...item, x: position.x, y: position.y };
  });
  // P0's W widgets regain their original width 3 even on a 2-column viewport.
  // Reject exotic input sizes that cannot safely return to the 7 × 5 model.
  if (
    !canonical.every((item, index) =>
      fits(
        item,
        canonical.filter((_, otherIndex) => otherIndex !== index),
        GRID_COLUMNS,
        GRID_ROWS,
      ),
    )
  )
    return null;
  return canonical;
}

export function resizeWidget(
  layout: Layout,
  id: WidgetId,
  size: WidgetSize,
): WorkbenchLayoutItem[] | null {
  if (id !== 'notes') return null;
  const dimensions =
    size === 'small'
      ? { width: 1, height: 1 }
      : size === 'medium'
        ? { width: 2, height: 1 }
        : size === 'large'
          ? { width: 2, height: 2 }
          : null;
  const index = layout.findIndex((item) => item.id === id);
  const current = layout[index];
  if (!dimensions || !current) return null;
  const others = layout.filter((_, itemIndex) => itemIndex !== index);
  const requested = { ...current, ...dimensions };
  const candidate = fits(requested, others, GRID_COLUMNS, GRID_ROWS)
    ? requested
    : firstFree(requested, others, GRID_COLUMNS, GRID_ROWS);
  if (!candidate) return null;
  return layout.map((item, itemIndex) => (itemIndex === index ? candidate : { ...item }));
}

export function addWidget(layout: Layout, id: WidgetId): WorkbenchLayoutItem[] | null {
  const definition = DEFAULT_WORKBENCH_LAYOUT.find((item) => item.id === id);
  if (!definition) return null;
  if (layout.some((item) => item.id === id)) return getWorkbenchLayout(layout);
  const preferred = { ...definition };
  const candidate = fits(preferred, layout, GRID_COLUMNS, GRID_ROWS)
    ? preferred
    : firstFree(preferred, layout, GRID_COLUMNS, GRID_ROWS);
  return candidate ? [...getWorkbenchLayout(layout), candidate] : null;
}

export function removeWidget(layout: Layout, id: WidgetId): WorkbenchLayoutItem[] {
  return layout.filter((item) => item.id !== id).map((item) => ({ ...item }));
}

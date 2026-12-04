import type { WidgetPlacement } from '../widget-system/contract';

import { GRID_COLUMNS, GRID_ROWS } from '../widget-system/grid';
export { GRID_COLUMNS, GRID_ROWS } from '../widget-system/grid';

type WidgetId = string;
type Layout = readonly WidgetPlacement[];

class ViewportCapacityError extends RangeError {
  constructor() {
    super('The viewport grid has no room for every workbench widget.');
  }
}

export function getWorkbenchLayout(value: Layout = []): WidgetPlacement[] {
  return value.map((item) => ({ ...item }));
}

function validGrid(columns: number, rows: number): boolean {
  return Number.isSafeInteger(columns) && columns > 0 && Number.isSafeInteger(rows) && rows > 0;
}

function intersects(a: WidgetPlacement, b: WidgetPlacement): boolean {
  return a.x < b.x + b.width && a.x + a.width > b.x && a.y < b.y + b.height && a.y + a.height > b.y;
}

function fits(item: WidgetPlacement, others: Layout, columns: number, rows: number): boolean {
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
  item: WidgetPlacement,
  others: Layout,
  columns: number,
  rows: number,
): WidgetPlacement | null {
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
): WidgetPlacement[] {
  if (!validGrid(columns, rows)) throw new RangeError('Grid dimensions must be positive integers.');
  const source = layout.map((item) => {
    if (!validGrid(item.width, item.height)) throw new RangeError('Invalid workbench dimensions.');
    return { ...item, width: Math.min(item.width, columns) };
  });
  const seen = new Set<WidgetId>();
  for (const item of source) {
    if (
      typeof item.instanceId !== 'string' ||
      item.instanceId.length === 0 ||
      seen.has(item.instanceId) ||
      !Number.isInteger(item.width) ||
      !Number.isInteger(item.height) ||
      item.width < 1 ||
      item.height < 1
    ) {
      throw new RangeError('Invalid workbench layout.');
    }
    seen.add(item.instanceId);
  }
  const projected: WidgetPlacement[] = [];
  for (const item of source) {
    const candidate = fits(item, projected, columns, rows)
      ? { ...item }
      : firstFree(item, projected, columns, rows);
    if (!candidate) {
      // The canonical layout is untouched. Repacking only this viewport avoids
      // fragmentation such as full-width widgets in alternating mobile rows.
      const compacted: WidgetPlacement[] = [];
      for (const compactItem of source) {
        const free = firstFree(compactItem, compacted, columns, rows);
        if (!free) throw new ViewportCapacityError();
        compacted.push(free);
      }
      return compacted;
    }
    projected.push(candidate);
  }
  return projected;
}

/**
 * Display-only projection. A narrow viewport may scroll beyond the canonical
 * ten rows; callers must persist the original 14 × 10 cells, never this result.
 */
export function projectViewport(
  layout: Layout,
  columns: number,
): { layout: WidgetPlacement[]; rows: number } {
  if (
    !layout.every((item, index) =>
      fits(
        item,
        layout.filter((_, otherIndex) => otherIndex !== index),
        GRID_COLUMNS,
        GRID_ROWS,
      ),
    )
  )
    throw new RangeError('Viewport projection requires a canonical 14 × 10 layout.');
  const maximumRows = GRID_ROWS + layout.reduce((sum, item) => sum + item.height, 0);
  for (let rows = GRID_ROWS; ; rows += 1) {
    try {
      return { layout: projectLayout(layout, columns, rows), rows };
    } catch (error) {
      // Malformed IDs/dimensions are errors, not a reason to expand indefinitely.
      if (!(error instanceof ViewportCapacityError) || rows >= maximumRows) throw error;
    }
  }
}

export function moveWidget(
  layout: Layout,
  id: WidgetId,
  x: number,
  y: number,
  columns = GRID_COLUMNS,
  rows = GRID_ROWS,
): WidgetPlacement[] | null {
  if (!validGrid(columns, rows) || !Number.isFinite(x) || !Number.isFinite(y)) return null;
  const index = layout.findIndex((item) => item.instanceId === id);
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

function visualOrder(layout: Layout): WidgetPlacement[] {
  return layout
    .map((item) => ({ ...item }))
    .sort((left, right) => left.y - right.y || left.x - right.x);
}

/** Long mobile grids use insertion order; their extra display rows are never canonical cells. */
function mapExpandedDrop(
  layout: Layout,
  projected: Layout,
  placement: WidgetPlacement,
  x: number,
  y: number,
  columns: number,
  rows: number,
): WidgetPlacement[] | null {
  if (!Number.isFinite(x) || !Number.isFinite(y)) return null;
  if (
    !layout.every((item, index) =>
      fits(
        item,
        layout.filter((_, otherIndex) => otherIndex !== index),
        GRID_COLUMNS,
        GRID_ROWS,
      ),
    )
  )
    return null;
  const current = projected.find((item) => item.instanceId === placement.instanceId);
  const targetX = Math.max(
    0,
    Math.min(columns - Math.min(placement.width, columns), Math.round(x)),
  );
  // A gallery item may be inserted after the final visible row.
  const targetY = Math.max(0, Math.min(current ? rows - current.height : rows, Math.round(y)));
  if (current && targetX === current.x && targetY === current.y) return getWorkbenchLayout(layout);
  const movingForward =
    current && (targetY > current.y || (targetY === current.y && targetX > current.x));
  const ordered = visualOrder(projected).filter((item) => item.instanceId !== placement.instanceId);
  const index = ordered.findIndex(
    (item) =>
      item.y > targetY ||
      (item.y === targetY && (item.x > targetX || (item.x === targetX && !movingForward))),
  );
  ordered.splice(index < 0 ? ordered.length : index, 0, placement);
  const canonical = new Map(layout.map((item) => [item.instanceId, item]));
  canonical.set(placement.instanceId, placement);
  const desired = ordered.map((item) => canonical.get(item.instanceId)!);

  // Keep existing desktop positions when changing traversal order alone produces
  // the requested mobile order. Only a newly inserted instance needs free cells.
  const added = current ? placement : firstFree(placement, layout, GRID_COLUMNS, GRID_ROWS);
  if (added) {
    const preserved = desired.map((item) => ({
      ...(item.instanceId === placement.instanceId ? added : item),
    }));
    const actual = visualOrder(projectViewport(preserved, columns).layout);
    if (actual.every((item, itemIndex) => item.instanceId === desired[itemIndex]!.instanceId))
      return preserved;
  }

  // Repack with each original canonical size, retaining every instance. A drop
  // that cannot fit this fixed 14 × 10 model is rejected without changing input.
  const packed: WidgetPlacement[] = [];
  for (const item of desired) {
    const free = firstFree(item, packed, GRID_COLUMNS, GRID_ROWS);
    if (!free) return null;
    packed.push(free);
  }
  const actual = visualOrder(projectViewport(packed, columns).layout);
  return actual.every((item, itemIndex) => item.instanceId === desired[itemIndex]!.instanceId)
    ? packed
    : null;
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
): WidgetPlacement[] | null {
  if (!validGrid(columns, rows)) return null;
  let projected: WidgetPlacement[];
  try {
    projected = projectLayout(layout, columns, rows);
  } catch (error) {
    if (error instanceof RangeError) return null;
    throw error;
  }
  if (rows > GRID_ROWS) {
    const placement = layout.find((item) => item.instanceId === id);
    return placement ? mapExpandedDrop(layout, projected, placement, x, y, columns, rows) : null;
  }
  const moved = moveWidget(projected, id, x, y, columns, rows);
  if (!moved) return null;
  const positions = new Map(moved.map((item) => [item.instanceId, item]));
  const canonical = layout.map((item) => {
    const position = positions.get(item.instanceId)!;
    return { ...item, x: position.x, y: position.y };
  });
  // Restore each component's canonical dimensions after a viewport-only projection.
  // Reject exotic input sizes that cannot safely return to the 14 × 10 model.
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

/** Direct placement also swaps a single occupied desktop target when both rectangles still fit. */
export function rearrangeWidgetInViewport(
  layout: Layout,
  id: WidgetId,
  x: number,
  y: number,
  columns: number,
  rows = GRID_ROWS,
): WidgetPlacement[] | null {
  const moved = moveWidgetInViewport(layout, id, x, y, columns, rows);
  if (moved) return moved;
  if (columns !== GRID_COLUMNS || rows !== GRID_ROWS || !Number.isFinite(x) || !Number.isFinite(y))
    return null;
  const current = layout.find((item) => item.instanceId === id);
  if (!current) return null;
  const requested = {
    ...current,
    x: Math.max(0, Math.min(columns - current.width, Math.round(x))),
    y: Math.max(0, Math.min(rows - current.height, Math.round(y))),
  };
  const targets = layout.filter((item) => item.instanceId !== id && intersects(requested, item));
  if (targets.length !== 1) return null;
  const target = targets[0]!;
  const next = { ...current, x: target.x, y: target.y };
  const swapped = { ...target, x: current.x, y: current.y };
  const others = layout.filter(
    (item) => item.instanceId !== id && item.instanceId !== target.instanceId,
  );
  if (
    !fits(next, [...others, swapped], columns, rows) ||
    !fits(swapped, [...others, next], columns, rows)
  )
    return null;
  return layout.map((item) =>
    item.instanceId === id ? next : item.instanceId === target.instanceId ? swapped : { ...item },
  );
}

/** Size dimensions come from the component catalog, never a component-type switch. */
export function resizeWidget(
  layout: Layout,
  instanceId: string,
  dimensions: { readonly columns: number; readonly rows: number },
): WidgetPlacement[] | null {
  if (!validGrid(dimensions.columns, dimensions.rows)) return null;
  const index = layout.findIndex((item) => item.instanceId === instanceId);
  const current = layout[index];
  if (!current) return null;
  const others = layout.filter((_, itemIndex) => itemIndex !== index);
  const requested = { ...current, width: dimensions.columns, height: dimensions.rows };
  const candidate = fits(requested, others, GRID_COLUMNS, GRID_ROWS)
    ? requested
    : firstFree(requested, others, GRID_COLUMNS, GRID_ROWS);
  return candidate
    ? layout.map((item, itemIndex) => (itemIndex === index ? candidate : { ...item }))
    : null;
}

/** Find a free rectangle for a newly generated instance, retaining its preferred position. */
export function addWidget(layout: Layout, placement: WidgetPlacement): WidgetPlacement[] | null {
  if (!placement.instanceId || layout.some((item) => item.instanceId === placement.instanceId))
    return null;
  if (!validGrid(placement.width, placement.height)) return null;
  const candidate = fits(placement, layout, GRID_COLUMNS, GRID_ROWS)
    ? { ...placement }
    : firstFree(placement, layout, GRID_COLUMNS, GRID_ROWS);
  return candidate ? [...getWorkbenchLayout(layout), candidate] : null;
}

export function removeWidget(layout: Layout, instanceId: string): WidgetPlacement[] {
  return layout.filter((item) => item.instanceId !== instanceId).map((item) => ({ ...item }));
}

/** Add at the visible drop position without moving existing widgets out of the way. */
export function addWidgetInViewport(
  layout: Layout,
  placement: WidgetPlacement,
  x: number,
  y: number,
  columns: number,
  rows = GRID_ROWS,
): WidgetPlacement[] | null {
  if (!validGrid(columns, rows) || !Number.isFinite(x) || !Number.isFinite(y)) return null;
  if (
    !placement.instanceId ||
    layout.some((item) => item.instanceId === placement.instanceId) ||
    !validGrid(placement.width, placement.height) ||
    placement.height > rows
  )
    return null;
  let projected: WidgetPlacement[];
  try {
    projected = projectLayout(layout, columns, rows);
  } catch (error) {
    if (error instanceof RangeError) return null;
    throw error;
  }
  if (rows > GRID_ROWS) return mapExpandedDrop(layout, projected, placement, x, y, columns, rows);
  const width = Math.min(placement.width, columns);
  const candidate = {
    ...placement,
    width,
    x: Math.max(0, Math.min(columns - width, Math.round(x))),
    y: Math.max(0, Math.min(rows - placement.height, Math.round(y))),
  };
  if (!fits(candidate, projected, columns, rows)) return null;
  const positions = new Map(projected.map((item) => [item.instanceId, item]));
  const next = [
    ...layout.map((item) => ({
      ...item,
      x: positions.get(item.instanceId)!.x,
      y: positions.get(item.instanceId)!.y,
    })),
    { ...placement, x: candidate.x, y: candidate.y },
  ];
  return next.every((item, index) =>
    fits(
      item,
      next.filter((_, otherIndex) => otherIndex !== index),
      GRID_COLUMNS,
      GRID_ROWS,
    ),
  )
    ? next
    : null;
}

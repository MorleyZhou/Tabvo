import type { NavigationItem } from '../../data/types';

export const FAVORITE_DRAG_TYPE = 'application/x-tabvo-favorite';

export interface FavoriteDragPayload {
  version: 1;
  id: string;
  spaceId: string;
  token: string;
}

export type FavoriteDropTarget =
  | { kind: 'site'; id: string; placement: 'before' | 'after' | 'group' }
  | { kind: 'folder'; id: string; placement?: 'before' | 'after' | 'inside' }
  | { kind: 'root' };

export type FavoriteDropOperation =
  | { kind: 'move'; id: string; folderId: string | null; beforeId: string | null }
  | { kind: 'group'; sourceId: string; targetId: string };

const identifier = /^[A-Za-z0-9_-]{1,200}$/;

function isDragPayload(value: unknown): value is FavoriteDragPayload {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const record = value as Record<string, unknown>;
  const keys = Object.keys(record);
  return (
    keys.length === 4 &&
    keys.every((key) => ['version', 'id', 'spaceId', 'token'].includes(key)) &&
    record.version === 1 &&
    ['id', 'spaceId', 'token'].every(
      (key) => typeof record[key] === 'string' && identifier.test(record[key]),
    )
  );
}

/** The view also matches the token against its active local drag before accepting a drop. */
export function parseFavoriteDrag(value: string): FavoriteDragPayload | null {
  if (typeof value !== 'string' || value.length > 1024) return null;
  try {
    const payload: unknown = JSON.parse(value);
    return isDragPayload(payload) ? payload : null;
  } catch {
    return null;
  }
}

export function getSiteDropPlacement(
  clientY: number,
  top: number,
  height: number,
): 'before' | 'after' | 'group' {
  if (![clientY, top, height].every(Number.isFinite) || height <= 0) return 'group';
  const fraction = (clientY - top) / height;
  if (fraction < 0.25) return 'before';
  if (fraction > 0.75) return 'after';
  return 'group';
}

function validFolder(navigation: NavigationItem[], spaceId: string, folderId: string | null) {
  return (
    folderId === null ||
    navigation.some(
      (item) =>
        item.id === folderId &&
        item.type === 'folder' &&
        item.spaceId === spaceId &&
        item.folderId === null,
    )
  );
}

/** Resolve against the latest snapshot; positions never depend on the rendered search results. */
export function resolveFavoriteDrop(
  navigation: NavigationItem[],
  source: FavoriteDragPayload,
  target: FavoriteDropTarget,
): FavoriteDropOperation | null {
  if (!isDragPayload(source)) return null;
  const dragged = navigation.find((item) => item.id === source.id);
  if (!dragged || dragged.type !== 'site' || dragged.spaceId !== source.spaceId) return null;

  if (target.kind === 'root') {
    return { kind: 'move', id: dragged.id, folderId: null, beforeId: null };
  }
  if (target.kind === 'folder') {
    if (!validFolder(navigation, source.spaceId, target.id)) return null;
    if (!target.placement || target.placement === 'inside') {
      return { kind: 'move', id: dragged.id, folderId: target.id, beforeId: null };
    }
    if (target.placement === 'before') {
      return { kind: 'move', id: dragged.id, folderId: null, beforeId: target.id };
    }
    if (target.placement !== 'after') return null;
    const roots = navigation
      .filter(
        (item) =>
          item.id !== dragged.id && item.spaceId === source.spaceId && item.folderId === null,
      )
      .sort((a, b) => a.order - b.order);
    const index = roots.findIndex((item) => item.id === target.id);
    return { kind: 'move', id: dragged.id, folderId: null, beforeId: roots[index + 1]?.id ?? null };
  }
  if (target.kind !== 'site') return null;

  const destination = navigation.find((item) => item.id === target.id);
  if (
    !destination ||
    destination.type !== 'site' ||
    destination.id === dragged.id ||
    destination.spaceId !== source.spaceId ||
    !validFolder(navigation, source.spaceId, destination.folderId)
  ) {
    return null;
  }
  if (target.placement === 'group') {
    return { kind: 'group', sourceId: dragged.id, targetId: destination.id };
  }
  if (target.placement === 'before') {
    return {
      kind: 'move',
      id: dragged.id,
      folderId: destination.folderId,
      beforeId: destination.id,
    };
  }
  if (target.placement !== 'after') return null;

  const siblings = navigation
    .filter(
      (item) =>
        item.id !== dragged.id &&
        item.spaceId === source.spaceId &&
        item.folderId === destination.folderId &&
        (destination.folderId === null || item.type === 'site'),
    )
    .map((item, index) => ({ item, index }))
    .sort((a, b) => a.item.order - b.item.order || a.index - b.index)
    .map(({ item }) => item);
  const index = siblings.findIndex((item) => item.id === destination.id);
  return {
    kind: 'move',
    id: dragged.id,
    folderId: destination.folderId,
    beforeId: siblings[index + 1]?.id ?? null,
  };
}

import { useEffect, useRef, useState, type DragEvent } from 'react';
import type { NavigationItem } from '../../data/types';
import { notice, repository, useT } from '../../ui/store';
import {
  FAVORITE_DRAG_TYPE,
  getSiteDropPlacement,
  parseFavoriteDrag,
  resolveFavoriteDrop,
  type FavoriteDragPayload,
  type FavoriteDropTarget,
} from './drag';

type Options = {
  navigation: NavigationItem[];
  spaceId: string;
  query: string;
  onFolderReady: (folder: NavigationItem) => void;
};

export function useFavoriteDrag(options: Options) {
  const t = useT();
  const latest = useRef(options);
  latest.current = options;
  const active = useRef<FavoriteDragPayload | null>(null);
  const suppressClickUntil = useRef(0);
  const pending = useRef(false);
  const [draggingId, setDraggingId] = useState<string | null>(null);
  const [target, setTarget] = useState<FavoriteDropTarget | null>(null);
  const [saving, setSaving] = useState(false);
  const [announcement, setAnnouncement] = useState('');

  function clear() {
    if (active.current) suppressClickUntil.current = Date.now() + 250;
    active.current = null;
    setDraggingId(null);
    setTarget(null);
  }

  useEffect(() => {
    clear();
  }, [options.spaceId, options.query]);

  useEffect(() => {
    if (
      active.current &&
      !options.navigation.some(
        (item) => item.id === active.current?.id && item.spaceId === options.spaceId,
      )
    )
      clear();
  }, [options.navigation, options.spaceId]);

  useEffect(
    () => () => {
      active.current = null;
    },
    [],
  );

  function start(event: DragEvent<HTMLElement>, site: NavigationItem) {
    const current = latest.current;
    if (pending.current || current.query || site.spaceId !== current.spaceId) {
      event.preventDefault();
      return;
    }
    const payload: FavoriteDragPayload = {
      version: 1,
      id: site.id,
      spaceId: site.spaceId,
      token: crypto.randomUUID(),
    };
    event.dataTransfer.effectAllowed = 'move';
    event.dataTransfer.setData(FAVORITE_DRAG_TYPE, JSON.stringify(payload));
    event.dataTransfer.setData('text/plain', site.title);
    active.current = payload;
    setDraggingId(site.id);
    setTarget(null);
    setAnnouncement(
      t(
        '上下边缘排序，叠放网页新建文件夹。',
        'Drop at an edge to reorder, or stack pages to create a folder.',
      ),
    );
  }

  function end() {
    clear();
  }

  function accepts(event: DragEvent<HTMLElement>, destination: FavoriteDropTarget) {
    event.preventDefault();
    event.stopPropagation();
    const current = latest.current;
    const source = active.current;
    if (
      !source ||
      pending.current ||
      current.query ||
      source.spaceId !== current.spaceId ||
      !Array.from(event.dataTransfer.types).includes(FAVORITE_DRAG_TYPE) ||
      !resolveFavoriteDrop(current.navigation, source, destination)
    ) {
      event.dataTransfer.dropEffect = 'none';
      setTarget(null);
      return false;
    }
    event.dataTransfer.dropEffect = 'move';
    return true;
  }

  function over(event: DragEvent<HTMLElement>, destination: FavoriteDropTarget) {
    if (!accepts(event, destination)) return;
    setTarget((previous) =>
      JSON.stringify(previous) === JSON.stringify(destination) ? previous : destination,
    );
    if (destination.kind === 'site') {
      const item = latest.current.navigation.find((value) => value.id === destination.id);
      setAnnouncement(
        destination.placement === 'group'
          ? item?.folderId
            ? t('放入此文件夹', 'Move into this folder')
            : t('叠放新建文件夹', 'Create a folder with these pages')
          : destination.placement === 'before'
            ? t('放到此网页前面', 'Move before this page')
            : t('放到此网页后面', 'Move after this page'),
      );
    } else {
      setAnnouncement(
        destination.kind === 'root'
          ? t('移到收藏根目录末尾', 'Move to the end of favorites')
          : destination.placement === 'before'
            ? t('放到此文件夹前面', 'Move before this folder')
            : destination.placement === 'after'
              ? t('放到此文件夹后面', 'Move after this folder')
              : t('放入此文件夹', 'Move into this folder'),
      );
    }
  }

  function drop(event: DragEvent<HTMLElement>, destination: FavoriteDropTarget) {
    if (!accepts(event, destination)) {
      clear();
      return;
    }
    const source = active.current!;
    const payload = parseFavoriteDrag(event.dataTransfer.getData(FAVORITE_DRAG_TYPE));
    if (
      !payload ||
      payload.token !== source.token ||
      payload.id !== source.id ||
      payload.spaceId !== source.spaceId
    ) {
      clear();
      return;
    }
    const current = latest.current;
    const operation = resolveFavoriteDrop(current.navigation, source, destination);
    if (!operation) {
      clear();
      return;
    }
    const spaceId = current.spaceId;
    suppressClickUntil.current = Date.now() + 250;
    pending.current = true;
    setSaving(true);
    clear();
    const task =
      operation.kind === 'group'
        ? repository.groupNavigation(
            operation.sourceId,
            operation.targetId,
            t('新建文件夹', 'New folder'),
            spaceId,
          )
        : repository
            .moveNavigation(operation.id, {
              folderId: operation.folderId,
              beforeId: operation.beforeId,
              expectedSpaceId: spaceId,
            })
            .then(() => {
              return operation.folderId
                ? latest.current.navigation.find((item) => item.id === operation.folderId)
                : undefined;
            });
    void task
      .then((folder) => {
        if (folder && latest.current.spaceId === spaceId) {
          latest.current.onFolderReady(folder);
        }
        setAnnouncement(t('收藏位置已保存。', 'Favorite position saved.'));
      })
      .catch((error) => {
        notice(error);
        setAnnouncement(
          t('未能保存，收藏保持原样。', 'Could not save. Your favorites are unchanged.'),
        );
      })
      .finally(() => {
        pending.current = false;
        setSaving(false);
      });
  }

  function siteTarget(event: DragEvent<HTMLElement>, id: string): FavoriteDropTarget | null {
    const rect = event.currentTarget.getBoundingClientRect();
    if (rect.height <= 0) return null;
    return {
      kind: 'site',
      id,
      placement: getSiteDropPlacement(event.clientY, rect.top, rect.height),
    };
  }

  function unclaimed(event: DragEvent<HTMLElement>) {
    event.preventDefault();
    event.dataTransfer.dropEffect = 'none';
    setTarget(null);
  }

  function folderTarget(event: DragEvent<HTMLElement>, id: string): FavoriteDropTarget {
    const rect = event.currentTarget.getBoundingClientRect();
    const placement = getSiteDropPlacement(event.clientY, rect.top, rect.height);
    return { kind: 'folder', id, placement: placement === 'group' ? 'inside' : placement };
  }

  return {
    draggingId,
    target,
    saving,
    announcement,
    canDrag: !options.query && !saving,
    suppressClick: () => active.current !== null || Date.now() < suppressClickUntil.current,
    start,
    end,
    overSite(event: DragEvent<HTMLElement>, id: string) {
      const destination = siteTarget(event, id);
      if (destination) over(event, destination);
      else unclaimed(event);
    },
    dropSite(event: DragEvent<HTMLElement>, id: string) {
      const destination = siteTarget(event, id);
      if (destination) drop(event, destination);
      else {
        unclaimed(event);
        end();
      }
    },
    overFolder: (event: DragEvent<HTMLElement>, id: string) => over(event, folderTarget(event, id)),
    dropFolder: (event: DragEvent<HTMLElement>, id: string) => drop(event, folderTarget(event, id)),
    overRoot: (event: DragEvent<HTMLElement>) => over(event, { kind: 'root' }),
    dropRoot: (event: DragEvent<HTMLElement>) => drop(event, { kind: 'root' }),
    unclaimed,
    cancelDrop(event: DragEvent<HTMLElement>) {
      unclaimed(event);
      end();
    },
    leave(event: DragEvent<HTMLElement>) {
      const rect = event.currentTarget.getBoundingClientRect();
      if (
        event.clientX <= rect.left ||
        event.clientX >= rect.right ||
        event.clientY <= rect.top ||
        event.clientY >= rect.bottom
      )
        setTarget(null);
    },
  };
}

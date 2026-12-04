import {
  useEffect,
  useRef,
  useState,
  type CSSProperties,
  type DragEvent,
  type PointerEvent,
  type ReactNode,
} from 'react';
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuRadioGroup,
  ContextMenuRadioItem,
  ContextMenuSeparator,
  ContextMenuSub,
  ContextMenuSubContent,
  ContextMenuSubTrigger,
  ContextMenuTrigger,
} from '../components/ui/context-menu';
import { Plus, Settings, Sidebar, Trash2 } from 'lucide-react';
import { useComponents } from '../widget-system/react';
import { formatWidgetSize } from '../widget-system/size';
import type { WidgetInstance, WidgetPlacement, WorkbenchState } from '../widget-system/contract';
import { act, notice, repository, useTabvo, useT } from '../ui/store';
import { openSidebarView } from '../platform/browser';
import {
  addWidget,
  addWidgetInViewport,
  rearrangeWidgetInViewport,
  projectViewport,
  removeWidget,
} from './layout';
import { applyWidgetSizeChange, WidgetSizeChangeError } from './resize';
import { WidgetFrame, WidgetSettingsDialog } from './WidgetFrame';
import { WidgetGallery } from './WidgetGallery';
import { useLayoutMotion } from './useLayoutMotion';
import { canStartWidgetDrag, WidgetHoldGesture } from './drag';
import { GRID_ROWS } from '../widget-system/grid';
import './workbench-menu.css';

const empty: WorkbenchState = { revision: 0, instances: [], layout: [] };
const galleryDragType = 'application/x-tabvo-workbench-widget';
function useColumns() {
  const [width, setWidth] = useState(() => innerWidth);
  useEffect(() => {
    const update = () => setWidth(innerWidth);
    addEventListener('resize', update);
    return () => removeEventListener('resize', update);
  }, []);
  return width <= 600 ? 4 : width <= 1000 ? 10 : 14;
}

export function WorkbenchGrid({ onSettings }: { onSettings: () => void }) {
  const { snapshot } = useTabvo(),
    t = useT(),
    registry = useComponents();
  const persisted = snapshot?.settings.workbench ?? empty;
  const [committed, setCommitted] = useState<WorkbenchState | null>(null);
  const [pending, setPending] = useState<WorkbenchState | null>(null);
  const [gallery, setGallery] = useState(false),
    [saving, setSaving] = useState(false);
  const savingRef = useRef(false),
    alive = useRef(true);
  const [contextId, setContextId] = useState<string | null>(null);
  const settingsSequence = useRef(0);
  const [settingsDialog, setSettingsDialog] = useState<{
    sequence: number;
    instance: WidgetInstance;
    open: boolean;
  } | null>(null);
  const settingsId = settingsDialog?.instance.instanceId;
  const [announcement, setAnnouncement] = useState('');
  const [dragging, setDragging] = useState<{
    id: string;
    x: number;
    y: number;
    valid: boolean;
  } | null>(null);
  const savedState = committed && committed.revision > persisted.revision ? committed : persisted;
  const state = pending ?? savedState;
  const columns = useColumns(),
    grid = useRef<HTMLDivElement>(null);
  const viewport = projectViewport(state.layout, columns),
    projected = viewport.layout,
    rows = viewport.rows;
  useLayoutMotion(
    grid,
    JSON.stringify(
      projected.map(({ instanceId, x, y, width, height }) => [instanceId, x, y, width, height]),
    ),
    dragging !== null,
  );
  const stateRef = useRef(state);
  stateRef.current = state;
  const savedStateRef = useRef(savedState);
  savedStateRef.current = savedState;
  const clickGate = useRef<{ id: string; pointerId: number; until: number } | null>(null);
  const drag = useRef<{
    id: string;
    pointerId: number;
    pointerType: string;
    hold: WidgetHoldGesture;
    element: HTMLDivElement;
    clientX: number;
    clientY: number;
    offsetX: number;
    offsetY: number;
    cellX: number;
    cellY: number;
    left: number;
    top: number;
    startX: number;
    startY: number;
    columns: number;
    rows: number;
    state: WorkbenchState;
    next: WidgetPlacement[] | null;
  } | null>(null);
  const galleryDrag = useRef<{
    type: string;
    sizeId: string;
    payload: string;
    generation: number;
  } | null>(null);
  useEffect(() => {
    if (committed && persisted.revision >= committed.revision) setCommitted(null);
  }, [persisted.revision, committed]);

  function cancelDrag() {
    const current = drag.current;
    drag.current = null;
    current?.hold.cancel();
    if (current?.element.hasPointerCapture(current.pointerId))
      current.element.releasePointerCapture(current.pointerId);
    if (alive.current) setDragging(null);
  }
  useEffect(() => {
    alive.current = true;
    const cancel = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && drag.current) {
        event.preventDefault();
        cancelDrag();
      }
    };
    const hide = () => {
      if (document.hidden) cancelDrag();
    };
    const releaseCandidate = (event: globalThis.PointerEvent) => {
      if (clickGate.current?.pointerId === event.pointerId)
        clickGate.current.until = performance.now() + 500;
      if (drag.current?.pointerId === event.pointerId && !drag.current.hold.active) cancelDrag();
    };
    const cancelPointer = (event: globalThis.PointerEvent) => {
      if (event.pointerId === drag.current?.pointerId) cancelDrag();
    };
    const additionalPointer = (event: globalThis.PointerEvent) => {
      if (!event.isPrimary && drag.current?.pointerType === 'touch') cancelDrag();
    };
    // React's touch listener is passive. Prevent panning only after the hold
    // activates, leaving early movement and all unrelated touches native.
    const guardTouchMove = (event: TouchEvent) => {
      if (drag.current?.pointerType === 'touch' && drag.current.hold.active && event.cancelable)
        event.preventDefault();
    };
    addEventListener('keydown', cancel);
    addEventListener('resize', cancelDrag);
    addEventListener('blur', cancelDrag);
    addEventListener('scroll', cancelDrag, { passive: true });
    addEventListener('pointerup', releaseCandidate, true);
    addEventListener('pointercancel', cancelPointer, true);
    addEventListener('pointerdown', additionalPointer, true);
    addEventListener('touchmove', guardTouchMove, { passive: false });
    document.addEventListener('visibilitychange', hide);
    return () => {
      alive.current = false;
      cancelDrag();
      removeEventListener('keydown', cancel);
      removeEventListener('resize', cancelDrag);
      removeEventListener('blur', cancelDrag);
      removeEventListener('scroll', cancelDrag);
      removeEventListener('pointerup', releaseCandidate, true);
      removeEventListener('pointercancel', cancelPointer, true);
      removeEventListener('pointerdown', additionalPointer, true);
      removeEventListener('touchmove', guardTouchMove);
      document.removeEventListener('visibilitychange', hide);
    };
  }, []);

  function accept(saved: WorkbenchState) {
    if (saved.revision >= savedStateRef.current.revision) {
      savedStateRef.current = saved;
      stateRef.current = saved;
      setCommitted(saved);
    } else stateRef.current = savedStateRef.current;
  }
  async function saveChange(next: WorkbenchState, message: string) {
    if (savingRef.current || !snapshot)
      throw new Error(t('请稍后重试。', 'Please try again shortly.'));
    savingRef.current = true;
    setSaving(true);
    stateRef.current = next;
    setPending(next);
    try {
      const saved = await repository.saveWorkbench(next, next.revision);
      if (alive.current) {
        accept(saved);
        setAnnouncement(message);
      }
    } finally {
      savingRef.current = false;
      if (alive.current) {
        stateRef.current = savedStateRef.current;
        setPending(null);
        setSaving(false);
      }
    }
  }

  async function changeSize(instanceId: string, sizeId: string): Promise<void> {
    try {
      const result = await applyWidgetSizeChange(
        {
          state: stateRef.current,
          blocked: !snapshot || !!drag.current,
          lock: savingRef,
          getSize: (type, id) => registry.getWidget(type)?.sizes.find((entry) => entry.id === id),
          save: (next, revision) => repository.saveWorkbench(next, revision),
          commit: accept,
          setSaving,
        },
        instanceId,
        sizeId,
      );
      if (result === 'saved') setAnnouncement(t('尺寸已保存', 'Size saved'));
    } catch (error) {
      if (!(error instanceof WidgetSizeChangeError)) throw error;
      if (error.code === 'UNAVAILABLE')
        throw new Error(t('组件尺寸不可用。', 'Widget size unavailable.'));
      if (error.code === 'NO_ROOM')
        throw new Error(t('这里没有足够的空位。', 'There is not enough room here.'));
      throw new Error(
        t(
          '工作台正在处理操作，请稍后重试。',
          'Wait for the current workspace operation to finish.',
        ),
      );
    }
  }

  async function add(type: string, sizeId: string, position?: { x: number; y: number }) {
    if (savingRef.current || !snapshot || drag.current) return;
    const current = stateRef.current;
    const definition = registry.getWidget(type),
      size = definition?.sizes.find((entry) => entry.id === sizeId);
    if (!definition || !size) throw new Error(t('组件不可用。', 'Widget unavailable.'));
    const count = current.instances.filter((entry) => entry.componentType === type).length;
    const limit =
      definition.multiplicity.mode === 'single' ? 1 : definition.multiplicity.maxInstances;
    if (limit !== undefined && count >= limit)
      throw new Error(
        t('此组件已达到实例数量上限。', 'The widget instance limit has been reached.'),
      );
    const instanceId = crypto.randomUUID();
    const instance: WidgetInstance = {
      instanceId,
      componentType: type,
      sizeId,
      configVersion: definition.config.version,
      revision: 0,
      config: definition.config.parse(definition.config.createDefault()),
    };
    const placement: WidgetPlacement = {
      instanceId,
      x: definition.defaultPlacement?.x ?? 0,
      y: definition.defaultPlacement?.y ?? 0,
      width: size.columns,
      height: size.rows,
    };
    const layout = position
      ? addWidgetInViewport(current.layout, placement, position.x, position.y, columns, rows)
      : addWidget(current.layout, placement);
    if (!layout)
      throw new Error(
        t(
          '这里没有足够的空位，请换一个位置。',
          'There is not enough room here. Try another position.',
        ),
      );
    galleryDrag.current = null;
    await saveChange(
      { ...current, instances: [...current.instances, instance], layout },
      t('组件已添加', 'Widget added'),
    );
  }
  async function remove(instanceId: string) {
    if (savingRef.current || drag.current) return;
    const current = stateRef.current;
    await saveChange(
      {
        ...current,
        instances: current.instances.filter((entry) => entry.instanceId !== instanceId),
        layout: removeWidget(current.layout, instanceId),
      },
      t('组件已移除', 'Widget removed'),
    );
  }
  function metrics() {
    const element = grid.current!,
      box = element.getBoundingClientRect(),
      style = getComputedStyle(element);
    const gx = parseFloat(style.columnGap),
      gy = parseFloat(style.rowGap);
    return {
      left: box.left + parseFloat(style.paddingLeft),
      top: box.top + parseFloat(style.paddingTop),
      cellX:
        (box.width - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight) + gx) / columns,
      cellY:
        (box.height - parseFloat(style.paddingTop) - parseFloat(style.paddingBottom) + gy) / rows,
    };
  }
  function startDrag(event: PointerEvent<HTMLDivElement>, id: string) {
    if (!event.currentTarget.contains(event.target as Node)) return;
    if (!drag.current) clickGate.current = null;
    if (savingRef.current || !snapshot || event.button !== 0 || !event.isPrimary || drag.current)
      return;
    if (!canStartWidgetDrag(event.target as Element)) return;
    const box = metrics(),
      item = projected.find((entry) => entry.instanceId === id);
    if (!item) return;
    drag.current = {
      id,
      pointerId: event.pointerId,
      pointerType: event.pointerType,
      hold: new WidgetHoldGesture(),
      element: event.currentTarget,
      clientX: event.clientX,
      clientY: event.clientY,
      offsetX: event.clientX - box.left - item.x * box.cellX,
      offsetY: event.clientY - box.top - item.y * box.cellY,
      ...box,
      startX: item.x,
      startY: item.y,
      columns,
      rows,
      state: stateRef.current,
      next: null,
    };
    const candidate = drag.current;
    candidate.hold.start(() => {
      if (
        drag.current !== candidate ||
        !alive.current ||
        savingRef.current ||
        document.hidden ||
        stateRef.current !== candidate.state
      ) {
        if (drag.current === candidate) cancelDrag();
        return;
      }
      candidate.element.setPointerCapture(candidate.pointerId);
      clickGate.current = { id, pointerId: candidate.pointerId, until: performance.now() + 500 };
      setDragging({ id, x: 0, y: 0, valid: true });
      setAnnouncement(t('可以拖动组件，松手保存。', 'Drag the widget, then release to save.'));
    });
  }
  function moveDrag(event: PointerEvent<HTMLDivElement>) {
    const item = drag.current;
    if (!item || item.pointerId !== event.pointerId) return;
    if (
      !item.hold.move(event.clientX - item.clientX, event.clientY - item.clientY, item.pointerType)
    ) {
      if (!item.hold.waiting) cancelDrag();
      return;
    }
    clickGate.current = { id: item.id, pointerId: item.pointerId, until: performance.now() + 500 };
    const x = Math.round((event.clientX - item.offsetX - item.left) / item.cellX);
    const y = Math.round((event.clientY - item.offsetY - item.top) / item.cellY);
    const next = rearrangeWidgetInViewport(
      item.state.layout,
      item.id,
      x,
      y,
      item.columns,
      item.rows,
    );
    item.next = x === item.startX && y === item.startY ? null : next;
    setDragging({
      id: item.id,
      x: event.clientX - item.clientX,
      y: event.clientY - item.clientY,
      valid: next !== null,
    });
    event.preventDefault();
  }
  function endDrag(event: PointerEvent<HTMLDivElement>) {
    const item = drag.current;
    if (!item || item.pointerId !== event.pointerId) return;
    const active = item.hold.active;
    if (active) moveDrag(event);
    cancelDrag();
    if (!active) return;
    clickGate.current = { id: item.id, pointerId: item.pointerId, until: performance.now() + 500 };
    event.preventDefault();
    if (item.next)
      void saveChange(
        { ...item.state, layout: item.next },
        t('位置已保存', 'Position saved'),
      ).catch(notice);
  }
  function startGalleryDrag(event: DragEvent<HTMLElement>, type: string, sizeId: string) {
    if (savingRef.current || drag.current) {
      event.preventDefault();
      return;
    }
    const payload = JSON.stringify({ type, sizeId, token: crypto.randomUUID() });
    galleryDrag.current = { type, sizeId, payload, generation: registry.versionOf(type) };
    event.dataTransfer.effectAllowed = 'copy';
    event.dataTransfer.setData(galleryDragType, payload);
  }
  function drop(event: DragEvent<HTMLDivElement>) {
    const source = galleryDrag.current;
    if (!source || !event.dataTransfer.types.includes(galleryDragType)) return;
    event.preventDefault();
    galleryDrag.current = null;
    if (event.dataTransfer.getData(galleryDragType) !== source.payload) return;
    if (registry.versionOf(source.type) !== source.generation) return;
    const box = metrics();
    void add(source.type, source.sizeId, {
      x: Math.floor((event.clientX - box.left) / box.cellX),
      y: Math.floor((event.clientY - box.top) / box.cellY),
    }).catch(notice);
  }

  const selected = state.instances.find((entry) => entry.instanceId === contextId);
  const selectedDefinition = selected && registry.getWidget(selected.componentType);
  const liveSettingsInstance = savedState.instances.find(
    (entry) => entry.instanceId === settingsId,
  );
  const settingsInstance = liveSettingsInstance ?? settingsDialog?.instance;
  useEffect(() => {
    if (settingsDialog?.open && !liveSettingsInstance)
      setSettingsDialog((current) =>
        current?.sequence === settingsDialog.sequence ? { ...current, open: false } : current,
      );
  }, [settingsDialog?.sequence, settingsDialog?.open, liveSettingsInstance]);
  const defaultSidebar =
    registry.list().find((entry) => entry.sidebar?.default)?.sidebar ??
    registry.list().find((entry) => entry.sidebar)?.sidebar;
  function menu(label: string, icon: ReactNode, action: () => void, disabled = false) {
    return (
      <ContextMenuItem
        className="workspace-menu-item"
        disabled={saving || !snapshot || disabled}
        onClick={() => {
          if (!savingRef.current && snapshot) action();
        }}
      >
        {icon}
        <span>{label}</span>
      </ContextMenuItem>
    );
  }

  return (
    <>
      <ContextMenu>
        <ContextMenuTrigger
          ref={grid}
          className={'workspace-grid' + (dragging ? ' is-rearranging' : '')}
          role="region"
          aria-label={t('工作台网格', 'Workspace grid')}
          tabIndex={0}
          inert={saving || !snapshot}
          style={
            {
              '--grid-columns': columns,
              '--grid-rows': rows,
              minHeight: rows > GRID_ROWS ? rows * 64 + 80 : undefined,
            } as CSSProperties
          }
          onDragOver={(event) => {
            if (galleryDrag.current && event.dataTransfer.types.includes(galleryDragType)) {
              event.preventDefault();
              event.dataTransfer.dropEffect = 'copy';
            }
          }}
          onDrop={drop}
          onTouchStart={(event) => {
            // Widget holds belong to arrangement, not Base UI's 500ms menu timer.
            if (
              !event.currentTarget.contains(event.target as Node) ||
              (event.target as Element).closest('[data-instance-id]')
            )
              event.preventBaseUIHandler();
          }}
          onContextMenu={(event) => {
            if (!event.currentTarget.contains(event.target as Node)) event.preventBaseUIHandler();
          }}
          onContextMenuCapture={(event) => {
            if (!event.currentTarget.contains(event.target as Node)) return;
            const held =
              drag.current?.hold.active ||
              (clickGate.current && performance.now() <= clickGate.current.until);
            if (held) {
              event.preventDefault();
              event.stopPropagation();
              return;
            }
            cancelDrag();
            setContextId(
              (event.target as Element).closest<HTMLElement>('[data-instance-id]')?.dataset
                .instanceId ?? null,
            );
          }}
        >
          {projected.map((placement) => {
            const instance = state.instances.find(
              (entry) => entry.instanceId === placement.instanceId,
            );
            if (!instance) return null;
            return (
              <div
                className={'workspace-widget workspace-widget-' + instance.componentType}
                key={instance.instanceId}
                data-instance-id={instance.instanceId}
                data-widget-id={instance.componentType}
                data-grid-width={placement.width}
                data-grid-height={placement.height}
                data-dragging={dragging?.id === instance.instanceId || undefined}
                data-drop-valid={dragging?.id === instance.instanceId ? dragging.valid : undefined}
                style={{
                  gridColumn: placement.x + 1 + ' / span ' + placement.width,
                  gridRow: placement.y + 1 + ' / span ' + placement.height,
                  transform:
                    dragging?.id === instance.instanceId
                      ? 'translate(' + dragging.x + 'px, ' + dragging.y + 'px)'
                      : undefined,
                }}
                onPointerDownCapture={(event) => startDrag(event, instance.instanceId)}
                onPointerMove={moveDrag}
                onPointerUp={endDrag}
                onPointerLeave={() => {
                  if (drag.current?.id === instance.instanceId && drag.current.hold.waiting)
                    cancelDrag();
                }}
                onPointerCancel={(event) => {
                  if (event.pointerId === drag.current?.pointerId) cancelDrag();
                }}
                onLostPointerCapture={(event) => {
                  if (event.pointerId === drag.current?.pointerId) cancelDrag();
                }}
                onClickCapture={(event) => {
                  if (
                    event.detail > 0 &&
                    clickGate.current?.id === instance.instanceId &&
                    performance.now() <= clickGate.current.until
                  ) {
                    event.preventDefault();
                    event.stopPropagation();
                    clickGate.current = null;
                  }
                }}
                onDragStart={(event) => {
                  if (drag.current?.id === instance.instanceId) event.preventDefault();
                }}
              >
                <div className="widget-content">
                  <WidgetFrame
                    instance={instance}
                    editing={dragging !== null}
                    onSizeChange={(sizeId) => changeSize(instance.instanceId, sizeId)}
                  />
                </div>
              </div>
            );
          })}
        </ContextMenuTrigger>
        <ContextMenuContent
          className="workspace-menu dropdown"
          finalFocus={() => (gallery || settingsId ? false : true)}
        >
          {menu(
            t('添加组件…', 'Add widget…'),
            <Plus size={16} />,
            () => setGallery(true),
            dragging !== null,
          )}
          {selected &&
            menu(
              t('组件设置', 'Widget settings'),
              <Settings size={16} />,
              () =>
                setSettingsDialog({
                  sequence: ++settingsSequence.current,
                  instance: selected,
                  open: true,
                }),
              !selectedDefinition || dragging !== null,
            )}
          {selected && selectedDefinition && selectedDefinition.sizes.length > 1 && (
            <ContextMenuSub>
              <ContextMenuSubTrigger
                className="workspace-menu-item"
                disabled={saving || !snapshot || dragging !== null}
              >
                <span>{t('组件尺寸', 'Widget size')}</span>
              </ContextMenuSubTrigger>
              <ContextMenuSubContent className="workspace-menu dropdown">
                <ContextMenuRadioGroup
                  value={selected.sizeId}
                  onValueChange={(id) => {
                    void changeSize(selected.instanceId, id).catch(notice);
                  }}
                  disabled={saving || !snapshot || dragging !== null}
                >
                  {selectedDefinition.sizes.map((size) => (
                    <ContextMenuRadioItem
                      className="workspace-menu-item workspace-menu-radio"
                      key={size.id}
                      value={size.id}
                      closeOnClick
                    >
                      <span>{formatWidgetSize(size)}</span>
                    </ContextMenuRadioItem>
                  ))}
                </ContextMenuRadioGroup>
              </ContextMenuSubContent>
            </ContextMenuSub>
          )}
          {selected &&
            menu(
              t('移除组件', 'Remove widget'),
              <Trash2 size={16} />,
              () => {
                void remove(selected.instanceId).catch(notice);
              },
              dragging !== null,
            )}
          <ContextMenuSeparator className="workspace-menu-separator" />
          {menu(t('设置', 'Settings'), <Settings size={16} />, onSettings)}
          {menu(
            defaultSidebar
              ? t(
                  '打开' + defaultSidebar.title['zh-CN'] + '侧栏',
                  'Open ' + defaultSidebar.title.en + ' sidebar',
                )
              : t('打开侧栏', 'Open sidebar'),
            <Sidebar size={16} />,
            () => {
              if (defaultSidebar) act(openSidebarView(defaultSidebar.id));
            },
            !defaultSidebar,
          )}
        </ContextMenuContent>
      </ContextMenu>
      <p className="sr-only" aria-live="polite">
        {announcement}
      </p>
      <WidgetGallery
        open={gallery}
        onOpenChange={(open) => {
          setGallery(open);
          if (!open) galleryDrag.current = null;
        }}
        state={state}
        disabled={saving || !snapshot || dragging !== null}
        onAdd={(type, size) => {
          void add(type, size).catch(notice);
        }}
        onDragStart={startGalleryDrag}
        onDragEnd={() => {
          galleryDrag.current = null;
        }}
      />
      {settingsDialog && settingsInstance && (
        <WidgetSettingsDialog
          key={settingsDialog.sequence}
          instance={settingsInstance}
          open={settingsDialog.open}
          onOpenChange={(open) =>
            setSettingsDialog((current) =>
              current?.sequence === settingsDialog.sequence ? { ...current, open } : current,
            )
          }
          onOpenChangeComplete={(open) => {
            if (!open)
              setSettingsDialog((current) =>
                current?.sequence === settingsDialog.sequence && !current.open ? null : current,
              );
          }}
        />
      )}
    </>
  );
}

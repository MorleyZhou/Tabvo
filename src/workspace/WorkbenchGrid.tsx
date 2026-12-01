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
import { Check, GripVertical, Minus, Plus, Settings, Sidebar } from 'lucide-react';
import { useComponents } from '../widget-system/react';
import type { WidgetInstance, WidgetPlacement, WorkbenchState } from '../widget-system/contract';
import { act, notice, repository, useTabvo, useT } from '../ui/store';
import { openSidebarView } from '../platform/browser';
import {
  addWidget,
  addWidgetInViewport,
  moveWidgetInViewport,
  projectViewport,
  removeWidget,
  resizeWidget,
} from './layout';
import { WidgetFrame, WidgetSettingsDialog } from './WidgetFrame';
import { WidgetGallery } from './WidgetGallery';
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
  return width <= 600 ? 2 : width <= 1000 ? 5 : 7;
}
export function WorkbenchGrid({ onSettings }: { onSettings: () => void }) {
  const { snapshot } = useTabvo(),
    t = useT(),
    registry = useComponents();
  const persisted = snapshot?.settings.workbench ?? empty;
  const [draft, setDraft] = useState<WorkbenchState | null>(null);
  const [committed, setCommitted] = useState<WorkbenchState | null>(null);
  const [gallery, setGallery] = useState(false),
    [saving, setSaving] = useState(false);
  const [contextId, setContextId] = useState<string | null>(null);
  const [settingsId, setSettingsId] = useState<string | null>(null);
  const [announcement, setAnnouncement] = useState('');
  const [dragging, setDragging] = useState<{
    id: string;
    x: number;
    y: number;
    valid: boolean;
  } | null>(null);
  const editing = draft !== null;
  const state =
    draft ?? (committed && committed.revision > persisted.revision ? committed : persisted);
  const language = snapshot?.settings.language ?? 'zh-CN';
  const columns = useColumns(),
    grid = useRef<HTMLDivElement>(null);
  const viewport = projectViewport(state.layout, columns),
    projected = viewport.layout,
    rows = viewport.rows;
  const stateRef = useRef(state);
  stateRef.current = state;
  const editingRef = useRef(editing);
  editingRef.current = editing;
  const drag = useRef<{
    id: string;
    pointerId: number;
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
  const galleryDrag = useRef<{ type: string; presetId: string; payload: string } | null>(null);
  useEffect(() => {
    if (committed && persisted.revision >= committed.revision) setCommitted(null);
  }, [persisted.revision, committed]);
  function title(instance: WidgetInstance) {
    return (
      registry.getWidget(instance.componentType)?.title[language] ??
      t('不可用组件', 'Unavailable widget')
    );
  }
  function change(next: WorkbenchState) {
    if (!saving && snapshot) setDraft(next);
  }
  function begin() {
    if (!saving && snapshot && !drag.current) setDraft(structuredClone(state));
  }
  function cancelDrag() {
    drag.current = null;
    setDragging(null);
  }
  useEffect(() => {
    const cancel = (event: KeyboardEvent) => {
      if (
        event.key === 'Escape' &&
        !event.defaultPrevented &&
        !(event.target as Element | null)?.closest('[role=dialog],[role=menu]') &&
        editingRef.current &&
        !saving
      ) {
        cancelDrag();
        setDraft(null);
      }
    };
    addEventListener('keydown', cancel);
    addEventListener('resize', cancelDrag);
    return () => {
      removeEventListener('keydown', cancel);
      removeEventListener('resize', cancelDrag);
    };
  }, [saving]);
  function finish() {
    if (!draft || saving || drag.current) return;
    setSaving(true);
    void repository
      .saveWorkbench(draft, draft.revision)
      .then((saved) => {
        setCommitted(saved);
        setDraft(null);
        setAnnouncement(t('布局已保存', 'Layout saved'));
      })
      .catch(notice)
      .finally(() => setSaving(false));
  }
  function changePreset(instanceId: string, presetId: string) {
    if (saving || drag.current) return;
    const instance = state.instances.find((entry) => entry.instanceId === instanceId);
    const definition = instance && registry.getWidget(instance.componentType);
    const preset = definition?.presets.find((entry) => entry.id === presetId);
    if (!instance || !preset) throw new Error(t('组件规格不可用。', 'Widget preset unavailable.'));
    const next = resizeWidget(state.layout, instanceId, preset);
    if (!next) throw new Error(t('这里没有足够的空位。', 'There is not enough room here.'));
    change({
      ...state,
      instances: state.instances.map((entry) =>
        entry.instanceId === instanceId ? { ...entry, presetId } : entry,
      ),
      layout: next,
    });
  }
  function add(type: string, presetId: string, position?: { x: number; y: number }) {
    if (saving || !snapshot || drag.current) return;
    const definition = registry.getWidget(type),
      preset = definition?.presets.find((entry) => entry.id === presetId);
    if (!definition || !preset) throw new Error(t('组件不可用。', 'Widget unavailable.'));
    const count = state.instances.filter((entry) => entry.componentType === type).length;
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
      presetId,
      configVersion: definition.config.version,
      revision: 0,
      config: definition.config.parse(definition.config.createDefault()),
    };
    const placement: WidgetPlacement = {
      instanceId,
      x: definition.defaultPlacement?.x ?? 0,
      y: definition.defaultPlacement?.y ?? 0,
      width: preset.columns,
      height: preset.rows,
    };
    const layout = position
      ? addWidgetInViewport(state.layout, placement, position.x, position.y, columns, rows)
      : addWidget(state.layout, placement);
    if (!layout)
      throw new Error(
        t(
          '这里没有足够的空位，请换一个位置。',
          'There is not enough room here. Try another position.',
        ),
      );
    change({ ...state, instances: [...state.instances, instance], layout });
    setGallery(false);
    galleryDrag.current = null;
    setAnnouncement(t('组件已添加，点击完成保存。', 'Widget added. Choose Done to save.'));
  }
  function remove(instanceId: string) {
    if (saving || drag.current) return;
    change({
      ...state,
      instances: state.instances.filter((entry) => entry.instanceId !== instanceId),
      layout: removeWidget(state.layout, instanceId),
    });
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
    if (!editing || saving || !snapshot || event.button !== 0 || drag.current) return;
    const target = event.target as Element;
    if (
      !target.closest('[data-widget-drag-handle]') &&
      target.closest(
        'button,a,input,textarea,select,[contenteditable]:not([contenteditable="false"]),[role="button"],[role="textbox"],[role="combobox"]',
      )
    )
      return;
    const box = metrics(),
      item = projected.find((entry) => entry.instanceId === id)!;
    drag.current = {
      id,
      pointerId: event.pointerId,
      clientX: event.clientX,
      clientY: event.clientY,
      offsetX: event.clientX - box.left - item.x * box.cellX,
      offsetY: event.clientY - box.top - item.y * box.cellY,
      ...box,
      startX: item.x,
      startY: item.y,
      columns,
      rows,
      state,
      next: null,
    };
    setDragging({ id, x: 0, y: 0, valid: true });
    event.currentTarget.setPointerCapture(event.pointerId);
    event.preventDefault();
  }
  function moveDrag(event: PointerEvent<HTMLDivElement>) {
    const item = drag.current;
    if (!item || item.pointerId !== event.pointerId) return;
    const x = Math.round((event.clientX - item.offsetX - item.left) / item.cellX),
      y = Math.round((event.clientY - item.offsetY - item.top) / item.cellY);
    const next = moveWidgetInViewport(item.state.layout, item.id, x, y, item.columns, item.rows);
    item.next = x === item.startX && y === item.startY ? null : next;
    setDragging({
      id: item.id,
      x: event.clientX - item.clientX,
      y: event.clientY - item.clientY,
      valid: next !== null,
    });
  }
  function endDrag(event: PointerEvent<HTMLDivElement>) {
    const item = drag.current;
    if (!item || item.pointerId !== event.pointerId) return;
    moveDrag(event);
    drag.current = null;
    setDragging(null);
    if (item.next) change({ ...item.state, layout: item.next });
  }
  function startGalleryDrag(event: DragEvent<HTMLElement>, type: string, presetId: string) {
    if (saving || drag.current) {
      event.preventDefault();
      return;
    }
    const payload = JSON.stringify({ type, presetId, token: crypto.randomUUID() });
    galleryDrag.current = { type, presetId, payload };
    event.dataTransfer.effectAllowed = 'copy';
    event.dataTransfer.setData(galleryDragType, payload);
  }
  function drop(event: DragEvent<HTMLDivElement>) {
    const source = galleryDrag.current;
    if (!source || !event.dataTransfer.types.includes(galleryDragType)) return;
    event.preventDefault();
    galleryDrag.current = null;
    if (event.dataTransfer.getData(galleryDragType) !== source.payload) return;
    const box = metrics();
    try {
      add(source.type, source.presetId, {
        x: Math.floor((event.clientX - box.left) / box.cellX),
        y: Math.floor((event.clientY - box.top) / box.cellY),
      });
    } catch (error) {
      notice(error);
    }
  }
  const selected = state.instances.find((entry) => entry.instanceId === contextId);
  const selectedDefinition = selected && registry.getWidget(selected.componentType);
  const settingsInstance = persisted.instances.find((entry) => entry.instanceId === settingsId);
  const defaultSidebar =
    registry.list().find((entry) => entry.sidebar?.default)?.sidebar ??
    registry.list().find((entry) => entry.sidebar)?.sidebar;
  function menu(label: string, icon: ReactNode, action: () => void, disabled = false) {
    return (
      <ContextMenuItem
        className="workspace-menu-item"
        disabled={saving || !snapshot || disabled}
        onClick={action}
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
          className={'workspace-grid ' + (editing ? 'is-editing' : '')}
          role="region"
          aria-label={t('工作台网格', 'Workspace grid')}
          tabIndex={0}
          inert={saving || !snapshot}
          style={
            {
              '--grid-columns': columns,
              '--grid-rows': rows,
              minHeight: rows > 5 ? rows * 128 + 80 : undefined,
            } as CSSProperties
          }
          onDragOver={(event) => {
            if (galleryDrag.current && event.dataTransfer.types.includes(galleryDragType)) {
              event.preventDefault();
              event.dataTransfer.dropEffect = 'copy';
            }
          }}
          onDrop={drop}
          onContextMenuCapture={(event) =>
            setContextId(
              (event.target as Element).closest<HTMLElement>('[data-instance-id]')?.dataset
                .instanceId ?? null,
            )
          }
        >
          {editing &&
            Array.from({ length: columns * rows }, (_, index) => index)
              .filter(
                (index) =>
                  !projected.some(
                    (item) =>
                      index % columns >= item.x &&
                      index % columns < item.x + item.width &&
                      Math.floor(index / columns) >= item.y &&
                      Math.floor(index / columns) < item.y + item.height,
                  ),
              )
              .map((index) => (
                <div
                  key={'cell-' + index}
                  className="grid-cell-guide"
                  aria-hidden="true"
                  style={{
                    gridColumn: (index % columns) + 1,
                    gridRow: Math.floor(index / columns) + 1,
                  }}
                />
              ))}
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
                onPointerDown={(event) => startDrag(event, instance.instanceId)}
                onPointerMove={moveDrag}
                onPointerUp={endDrag}
                onPointerCancel={(event) => {
                  if (event.pointerId === drag.current?.pointerId) cancelDrag();
                }}
                onLostPointerCapture={(event) => {
                  if (event.pointerId === drag.current?.pointerId) cancelDrag();
                }}
              >
                <div className="widget-content">
                  <WidgetFrame
                    instance={instance}
                    editing={editing}
                    onPresetChange={(presetId) => changePreset(instance.instanceId, presetId)}
                  />
                </div>
                {editing && (
                  <div className="widget-edit-controls">
                    <button
                      className="widget-drag-handle"
                      data-widget-drag-handle
                      aria-label={t('移动' + title(instance), 'Move ' + title(instance))}
                      onKeyDown={(event) => {
                        const delta: Record<string, [number, number]> = {
                          ArrowLeft: [-1, 0],
                          ArrowRight: [1, 0],
                          ArrowUp: [0, -1],
                          ArrowDown: [0, 1],
                        };
                        const step = delta[event.key];
                        if (!step) return;
                        event.preventDefault();
                        const next = moveWidgetInViewport(
                          state.layout,
                          instance.instanceId,
                          placement.x + step[0],
                          placement.y + step[1],
                          columns,
                          rows,
                        );
                        if (next) change({ ...state, layout: next });
                        else notice(t('这里没有足够的空位。', 'There is not enough room here.'));
                      }}
                    >
                      <GripVertical size={16} />
                    </button>
                    <button
                      className="widget-remove"
                      disabled={dragging !== null}
                      aria-label={t('移除' + title(instance), 'Remove ' + title(instance))}
                      onClick={() => remove(instance.instanceId)}
                    >
                      <Minus size={14} />
                    </button>
                  </div>
                )}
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
          {menu(
            t('编辑组件', 'Edit widgets'),
            <GripVertical size={16} />,
            begin,
            dragging !== null,
          )}
          {selected &&
            menu(
              t('组件设置', 'Widget settings'),
              <Settings size={16} />,
              () => setSettingsId(selected.instanceId),
              editing || !selectedDefinition,
            )}
          {selected && selectedDefinition && selectedDefinition.presets.length > 1 && (
            <ContextMenuSub>
              <ContextMenuSubTrigger className="workspace-menu-item">
                <span>{t('组件规格', 'Widget preset')}</span>
              </ContextMenuSubTrigger>
              <ContextMenuSubContent className="workspace-menu dropdown">
                <ContextMenuRadioGroup
                  value={selected.presetId}
                  onValueChange={(id) => {
                    try {
                      changePreset(selected.instanceId, id);
                    } catch (error) {
                      notice(error);
                    }
                  }}
                >
                  {selectedDefinition.presets.map((preset) => (
                    <ContextMenuRadioItem
                      className="workspace-menu-item workspace-menu-radio"
                      key={preset.id}
                      value={preset.id}
                      closeOnClick
                    >
                      <span>{preset.title[language]}</span>
                    </ContextMenuRadioItem>
                  ))}
                </ContextMenuRadioGroup>
              </ContextMenuSubContent>
            </ContextMenuSub>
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
          {editing &&
            menu(t('取消编辑', 'Cancel editing'), <Minus size={16} />, () => {
              cancelDrag();
              setDraft(null);
            })}
        </ContextMenuContent>
      </ContextMenu>
      {editing && (
        <button className="layout-done" onClick={finish} disabled={saving || !snapshot}>
          <Check size={16} />
          {saving ? t('保存中…', 'Saving…') : t('完成', 'Done')}
        </button>
      )}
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
        onAdd={(type, preset) => {
          try {
            add(type, preset);
          } catch (error) {
            notice(error);
          }
        }}
        onDragStart={startGalleryDrag}
        onDragEnd={() => {
          galleryDrag.current = null;
        }}
      />
      {settingsInstance && (
        <WidgetSettingsDialog
          key={settingsInstance.instanceId}
          instance={settingsInstance}
          close={() => setSettingsId(null)}
        />
      )}
    </>
  );
}

import {
  useEffect,
  useRef,
  useState,
  type CSSProperties,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
} from 'react';
import * as ContextMenu from '@radix-ui/react-context-menu';
import {
  Clock,
  MagnifyingGlass,
  Notebook,
  Plus,
  Minus,
  DotsSixVertical,
  Check,
  GearSix,
  SidebarSimple,
  Command,
  ClockCounterClockwise,
  CaretRight,
} from '@phosphor-icons/react';
import { Modal } from '../ui/primitives';
import { act, notice, repository, useTabvo, useT } from '../ui/store';
import { openSidebarView } from '../platform/browser';
import type { WorkbenchLayoutItem, WorkbenchWidgetId } from '../data/types';
import {
  getWorkbenchLayout,
  projectLayout,
  moveWidgetInViewport,
  resizeWidget,
  addWidget,
  removeWidget,
  GRID_ROWS,
} from './layout';
import { SearchWidget } from './SearchWidget';
import { NotesCard } from './NotesCard';

function useGridColumns() {
  const [width, setWidth] = useState(() => window.innerWidth);
  useEffect(() => {
    const resize = () => setWidth(window.innerWidth);
    window.addEventListener('resize', resize);
    return () => window.removeEventListener('resize', resize);
  }, []);
  return width <= 600 ? 2 : width <= 1000 ? 5 : 7;
}
function ClockWidget() {
  const { snapshot } = useTabvo();
  const t = useT();
  const [time, setTime] = useState(() => new Date());
  useEffect(() => {
    const timer = setInterval(() => setTime(new Date()), 1000);
    return () => clearInterval(timer);
  }, []);
  const locale = snapshot?.settings.language === 'en' ? 'en-US' : 'zh-CN';
  return (
    <section className="clock-widget" aria-label={t('时间', 'Time')}>
      <time>{time.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })}</time>
      <p>
        {time.toLocaleDateString(locale, { month: 'long', day: 'numeric' })}
        <span> · </span>
        {time.toLocaleDateString(locale, { weekday: 'long' })}
      </p>
    </section>
  );
}
const ids: WorkbenchWidgetId[] = ['clock', 'search', 'notes'];
const widgetIcons = { clock: Clock, search: MagnifyingGlass, notes: Notebook };
export function WorkbenchGrid({
  onSettings,
  onSessions,
  onCommand,
}: {
  onSettings: () => void;
  onSessions: () => void;
  onCommand: () => void;
}) {
  const { snapshot } = useTabvo();
  const t = useT();
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState<WorkbenchLayoutItem[]>([]);
  const [gallery, setGallery] = useState(false);
  const [saving, setSaving] = useState(false);
  const [contextId, setContextId] = useState<WorkbenchWidgetId | null>(null);
  const [announcement, setAnnouncement] = useState('');
  const grid = useRef<HTMLDivElement>(null);
  const columns = useGridColumns();
  const saved = getWorkbenchLayout(snapshot?.settings.workbenchLayout);
  const layout = editing ? draft : saved;
  const projected = projectLayout(layout, columns, GRID_ROWS);
  const titles: Record<WorkbenchWidgetId, string> = {
    clock: t('日期时间', 'Date and time'),
    search: t('搜索', 'Search'),
    notes: t('便笺', 'Notes'),
  };
  const drag = useRef<{
    id: WorkbenchWidgetId;
    offsetX: number;
    offsetY: number;
    startX: number;
    startY: number;
    cellX: number;
    cellY: number;
    columns: number;
    left: number;
    top: number;
    layout: WorkbenchLayoutItem[];
    next: WorkbenchLayoutItem[] | null;
  } | null>(null);
  const editingRef = useRef(editing);
  editingRef.current = editing;
  function beginEditing() {
    if (saving || !snapshot) return;
    if (!editing) {
      setDraft(getWorkbenchLayout(snapshot?.settings.workbenchLayout));
      setEditing(true);
    }
  }
  function change(next: WorkbenchLayoutItem[] | null) {
    if (saving || !snapshot) return;
    if (!next) {
      notice(
        t(
          '这里没有足够的空位，请先移动其他组件。',
          'There is not enough room here. Move another component first.',
        ),
      );
      return;
    }
    setDraft(next);
    setEditing(true);
  }
  function finish() {
    if (saving || !snapshot) return;
    setSaving(true);
    void repository
      .updateSettings({ workbenchLayout: draft })
      .then(() => {
        setEditing(false);
        setAnnouncement(t('布局已保存', 'Layout saved'));
      })
      .catch(notice)
      .finally(() => setSaving(false));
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
        setEditing(false);
        drag.current = null;
      }
    };
    window.addEventListener('keydown', cancel);
    return () => window.removeEventListener('keydown', cancel);
  }, [saving]);
  function startDrag(event: ReactPointerEvent<HTMLButtonElement>, id: WorkbenchWidgetId) {
    if (!editing || saving || !snapshot || event.button !== 0 || !grid.current) return;
    const box = grid.current.getBoundingClientRect();
    const styles = getComputedStyle(grid.current);
    const left = box.left + parseFloat(styles.paddingLeft);
    const top = box.top + parseFloat(styles.paddingTop);
    const gapX = parseFloat(styles.columnGap),
      gapY = parseFloat(styles.rowGap);
    const contentWidth =
      box.width - parseFloat(styles.paddingLeft) - parseFloat(styles.paddingRight);
    const contentHeight =
      box.height - parseFloat(styles.paddingTop) - parseFloat(styles.paddingBottom);
    const cellX = (contentWidth - gapX * (columns - 1)) / columns + gapX;
    const cellY = (contentHeight - gapY * (GRID_ROWS - 1)) / GRID_ROWS + gapY;
    const item = projected.find((item) => item.id === id)!;
    drag.current = {
      id,
      offsetX: event.clientX - left - item.x * cellX,
      offsetY: event.clientY - top - item.y * cellY,
      startX: item.x,
      startY: item.y,
      cellX,
      cellY,
      columns,
      left,
      top,
      layout,
      next: null,
    };
    event.currentTarget.setPointerCapture(event.pointerId);
    event.preventDefault();
  }
  function moveDrag(event: ReactPointerEvent<HTMLButtonElement>) {
    const state = drag.current;
    if (!state) return;
    const x = Math.round((event.clientX - state.offsetX - state.left) / state.cellX),
      y = Math.round((event.clientY - state.offsetY - state.top) / state.cellY);
    if (x === state.startX && y === state.startY) {
      state.next = null;
      setDraft(state.layout);
      return;
    }
    const next = moveWidgetInViewport(state.layout, state.id, x, y, state.columns);
    if (next) {
      state.next = next;
      setDraft(next);
    }
  }
  function endDrag() {
    const state = drag.current;
    drag.current = null;
    if (state?.next) setAnnouncement(t(`${titles[state.id]}已移动`, `${titles[state.id]} moved`));
  }
  function cancelDrag() {
    if (drag.current) setDraft(drag.current.layout);
    drag.current = null;
  }
  function menuItem(label: string, icon: ReactNode, select: () => void) {
    return (
      <ContextMenu.Item
        className="workspace-menu-item"
        disabled={saving || !snapshot}
        onSelect={select}
      >
        {icon}
        <span>{label}</span>
      </ContextMenu.Item>
    );
  }
  return (
    <>
      <ContextMenu.Root>
        <ContextMenu.Trigger asChild>
          <div
            ref={grid}
            className={`workspace-grid ${editing ? 'is-editing' : ''}`}
            role="region"
            aria-label={t('工作台网格', 'Workspace grid')}
            tabIndex={0}
            inert={saving || !snapshot}
            style={{ '--grid-columns': columns } as CSSProperties}
            onContextMenuCapture={(event) => {
              const value = (event.target as HTMLElement).closest<HTMLElement>('[data-widget-id]')
                ?.dataset.widgetId;
              setContextId(
                ids.includes(value as WorkbenchWidgetId) ? (value as WorkbenchWidgetId) : null,
              );
            }}
          >
            {editing &&
              Array.from({ length: columns * GRID_ROWS }, (_, index) => index)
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
                    key={`cell-${index}`}
                    className="grid-cell-guide"
                    aria-hidden="true"
                    style={{
                      gridColumn: (index % columns) + 1,
                      gridRow: Math.floor(index / columns) + 1,
                    }}
                  />
                ))}
            {projected.map((item) => {
              const Icon = widgetIcons[item.id];
              return (
                <div
                  className={`workspace-widget workspace-widget-${item.id}`}
                  key={item.id}
                  data-widget-id={item.id}
                  data-grid-width={item.width}
                  data-grid-height={item.height}
                  style={{
                    gridColumn: `${item.x + 1} / span ${item.width}`,
                    gridRow: `${item.y + 1} / span ${item.height}`,
                  }}
                >
                  <div className="widget-content" inert={editing}>
                    {item.id === 'clock' ? (
                      <ClockWidget />
                    ) : item.id === 'search' ? (
                      <SearchWidget />
                    ) : (
                      <NotesCard width={item.width} height={item.height} />
                    )}
                  </div>
                  {editing && (
                    <div className="widget-edit-controls">
                      <button
                        className="widget-drag-handle"
                        aria-label={t(`移动${titles[item.id]}`, `Move ${titles[item.id]}`)}
                        onPointerDown={(event) => startDrag(event, item.id)}
                        onPointerMove={moveDrag}
                        onPointerUp={endDrag}
                        onPointerCancel={cancelDrag}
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
                          change(
                            moveWidgetInViewport(
                              layout,
                              item.id,
                              item.x + step[0],
                              item.y + step[1],
                              columns,
                            ),
                          );
                        }}
                      >
                        <DotsSixVertical size={16} />
                      </button>
                      <button
                        className="widget-remove"
                        aria-label={t(`移除${titles[item.id]}`, `Remove ${titles[item.id]}`)}
                        onClick={() => change(removeWidget(layout, item.id))}
                      >
                        <Minus size={14} />
                      </button>
                      <span className="widget-size-badge">
                        <Icon size={12} />
                        {item.id === 'notes'
                          ? item.height > 1
                            ? 'L'
                            : item.width === 1
                              ? 'S'
                              : 'M'
                          : 'W'}
                      </span>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </ContextMenu.Trigger>
        <ContextMenu.Portal>
          <ContextMenu.Content className="workspace-menu dropdown">
            {menuItem(t('添加组件…', 'Add widget…'), <Plus size={16} />, () => setGallery(true))}
            {menuItem(t('编辑组件', 'Edit widgets'), <DotsSixVertical size={16} />, beginEditing)}
            {editing && contextId === 'notes' && (
              <ContextMenu.Sub>
                <ContextMenu.SubTrigger className="workspace-menu-item">
                  <Notebook size={16} />
                  <span>{t('组件尺寸', 'Widget size')}</span>
                  <CaretRight size={13} />
                </ContextMenu.SubTrigger>
                <ContextMenu.Portal>
                  <ContextMenu.SubContent className="workspace-menu dropdown">
                    <ContextMenu.RadioGroup
                      value={
                        layout.find((item) => item.id === 'notes')?.height === 2
                          ? 'large'
                          : layout.find((item) => item.id === 'notes')?.width === 1
                            ? 'small'
                            : 'medium'
                      }
                      onValueChange={(value) =>
                        change(resizeWidget(layout, 'notes', value as 'small' | 'medium' | 'large'))
                      }
                    >
                      {(['small', 'medium', 'large'] as const).map((size, index) => (
                        <ContextMenu.RadioItem
                          className="workspace-menu-item"
                          value={size}
                          key={size}
                        >
                          <ContextMenu.ItemIndicator forceMount className="workspace-size-check">
                            <Check size={13} />
                          </ContextMenu.ItemIndicator>
                          <span>
                            {[t('小型', 'Small'), t('中型', 'Medium'), t('大型', 'Large')][index]}
                          </span>
                          <small>{['1×1', '2×1', '2×2'][index]}</small>
                        </ContextMenu.RadioItem>
                      ))}
                    </ContextMenu.RadioGroup>
                  </ContextMenu.SubContent>
                </ContextMenu.Portal>
              </ContextMenu.Sub>
            )}
            <ContextMenu.Separator className="workspace-menu-separator" />
            {menuItem(t('设置', 'Settings'), <GearSix size={16} />, onSettings)}
            {menuItem(
              t('打开收藏侧栏', 'Open favorites sidebar'),
              <SidebarSimple size={16} />,
              () => act(openSidebarView('favorites')),
            )}
            {menuItem(t('快速命令', 'Quick commands'), <Command size={16} />, onCommand)}
            {menuItem(
              t('本机会话', 'Local sessions'),
              <ClockCounterClockwise size={16} />,
              onSessions,
            )}
            {editing &&
              menuItem(t('取消编辑', 'Cancel editing'), <Minus size={16} />, () =>
                setEditing(false),
              )}
          </ContextMenu.Content>
        </ContextMenu.Portal>
      </ContextMenu.Root>
      {editing && (
        <button className="layout-done" onClick={finish} disabled={saving || !snapshot}>
          <Check size={16} />
          {saving ? t('保存中…', 'Saving…') : t('完成', 'Done')}
        </button>
      )}
      <p className="sr-only" aria-live="polite">
        {announcement}
      </p>
      <Modal
        open={gallery}
        onOpenChange={setGallery}
        title={t('添加组件', 'Add widget')}
        description={t(
          '日期时间、搜索和便笺均可自由摆放。布局仅保存在此设备。',
          'Arrange date and time, search, and notes. This layout stays on this device.',
        )}
      >
        <div className="widget-gallery">
          {ids.map((id) => {
            const Icon = widgetIcons[id],
              present = layout.some((item) => item.id === id);
            return (
              <button
                className="gallery-item"
                key={id}
                disabled={present || saving || !snapshot}
                aria-label={t(`添加${titles[id]}`, `Add ${titles[id]}`)}
                onClick={() => {
                  const next = addWidget(layout, id);
                  if (next) {
                    change(next);
                    setGallery(false);
                  } else notice(t('没有足够的空位', 'There is not enough room'));
                }}
              >
                <Icon size={24} weight="light" />
                <span>
                  <strong>{titles[id]}</strong>
                  <small>
                    {id === 'notes' ? t('最近三篇 · 2×1', 'Recent notes · 2×1') : '3×1'}
                  </small>
                </span>
                <span className="gallery-state">
                  {present ? t('已添加', 'Added') : <Plus size={16} />}
                </span>
              </button>
            );
          })}
        </div>
      </Modal>
    </>
  );
}

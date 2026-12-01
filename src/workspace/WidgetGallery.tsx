import { useId, useMemo, useRef, useState, type DragEvent } from 'react';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '../components/ui/dialog';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from '../components/ui/dropdown-menu';
import { BookOpen, Check, ChevronDown, Code2, LayoutGrid, Plus, Zap } from 'lucide-react';
import type {
  AnyWidgetDefinition,
  WidgetInstance,
  WorkbenchState,
} from '../widget-system/contract';
import { useComponents } from '../widget-system/react';
import { useTabvo, useT } from '../ui/store';
import { WidgetPreview } from './WidgetPreview';
import './widget-gallery.css';

export interface WidgetGalleryProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  state: WorkbenchState;
  disabled?: boolean;
  onAdd: (componentType: string, presetId: string) => void;
  onDragStart?: (event: DragEvent<HTMLElement>, componentType: string, presetId: string) => void;
  onDragEnd?: () => void;
}

const categoryIds = ['all', 'tools', 'reading', 'developer'] as const;
type CategoryId = (typeof categoryIds)[number];
const categoryIcons = { all: LayoutGrid, tools: Zap, reading: BookOpen, developer: Code2 };

interface GalleryCardProps extends Pick<
  WidgetGalleryProps,
  'state' | 'disabled' | 'onAdd' | 'onDragStart' | 'onDragEnd'
> {
  definition: AnyWidgetDefinition;
  language: 'zh-CN' | 'en';
}

function GalleryCard({
  definition,
  state,
  disabled,
  onAdd,
  onDragStart,
  onDragEnd,
  language,
}: GalleryCardProps) {
  const registry = useComponents();
  const single = definition.multiplicity.mode === 'single';
  const existing = single
    ? state.instances.find((item) => item.componentType === definition.type)
    : undefined;
  const [selectedPresetId, setSelectedPresetId] = useState(
    existing?.presetId ?? definition.defaultPresetId,
  );
  const preset =
    definition.presets.find((item) => item.id === selectedPresetId) ??
    definition.presets.find((item) => item.id === definition.defaultPresetId)!;
  const count = state.instances.filter((item) => item.componentType === definition.type).length;
  const limit = single ? 1 : definition.multiplicity.maxInstances;
  const atLimit = limit !== undefined && count >= limit;
  const title = definition.title[language === 'en' ? 'en' : 'zh-CN'];
  const t = (zh: string, en: string) => (language === 'en' ? en : zh);
  const preview = useMemo(() => {
    try {
      const config = definition.config.parse(
        structuredClone(existing ? existing.config : definition.config.createDefault()),
      );
      const instance: WidgetInstance = {
        instanceId: `preview-${definition.type}`,
        componentType: definition.type,
        presetId: preset.id,
        configVersion: definition.config.version,
        revision: existing?.revision ?? 0,
        config,
      };
      return instance;
    } catch {
      return null;
    }
  }, [definition, preset.id, existing]);
  const unavailable = !!disabled || atLimit || !preview;
  const stateLabel = atLimit
    ? single
      ? t('已添加', 'Already added')
      : t('已达数量上限', 'Instance limit reached')
    : t('添加到工作台', 'Add to workspace');
  return (
    <article className="wg-card" data-component-type={definition.type}>
      <div
        className="wg-preview"
        role="img"
        aria-label={t(`${title}预览`, `${title} preview`)}
        draggable={!unavailable && !!onDragStart}
        onDragStart={(event) => {
          if (unavailable || !onDragStart || registry.getWidget(definition.type) !== definition) {
            event.preventDefault();
            return;
          }
          onDragStart(event, definition.type, preset.id);
        }}
        onDragEnd={onDragEnd}
      >
        <div className="wg-preview-content" inert>
          {preview ? (
            <WidgetPreview instance={preview} preset={preset} language={language} />
          ) : (
            <span className="wg-preview-state">{t('预览暂不可用', 'Preview unavailable')}</span>
          )}
        </div>
      </div>
      <div className="wg-card-meta">
        <div className="wg-card-copy">
          <strong>{title}</strong>
          {definition.presets.length > 1 && (
            <DropdownMenu>
              <DropdownMenuTrigger
                className="wg-size-trigger"
                disabled={!!disabled || atLimit}
                aria-label={t(`${title}规格`, `${title} preset`)}
              >
                {preset.title[language === 'en' ? 'en' : 'zh-CN']}
                <ChevronDown size={11} aria-hidden="true" />
              </DropdownMenuTrigger>
              <DropdownMenuContent
                className="wg-size-menu w-auto min-w-42"
                sideOffset={5}
                align="start"
              >
                <DropdownMenuRadioGroup
                  value={preset.id}
                  onValueChange={(value) => {
                    if (definition.presets.some((item) => item.id === value))
                      setSelectedPresetId(value);
                  }}
                >
                  {definition.presets.map((option) => (
                    <DropdownMenuRadioItem
                      className="wg-size-item"
                      value={option.id}
                      key={option.id}
                      closeOnClick
                    >
                      <span>{option.title[language === 'en' ? 'en' : 'zh-CN']}</span>
                    </DropdownMenuRadioItem>
                  ))}
                </DropdownMenuRadioGroup>
              </DropdownMenuContent>
            </DropdownMenu>
          )}
        </div>
        <button
          type="button"
          className="wg-add"
          disabled={unavailable}
          aria-label={atLimit ? `${title} · ${stateLabel}` : t(`添加${title}`, `Add ${title}`)}
          title={stateLabel}
          onClick={() => {
            if (!unavailable && registry.getWidget(definition.type) === definition)
              onAdd(definition.type, preset.id);
          }}
        >
          {atLimit ? <Check size={16} aria-hidden="true" /> : <Plus size={16} aria-hidden="true" />}
        </button>
      </div>
    </article>
  );
}

export function WidgetGallery({
  open,
  onOpenChange,
  state,
  disabled = false,
  onAdd,
  onDragStart,
  onDragEnd,
}: WidgetGalleryProps) {
  const registry = useComponents();
  const { snapshot } = useTabvo();
  const t = useT();
  const language = snapshot?.settings.language === 'en' ? 'en' : 'zh-CN';
  const id = useId();
  const returnFocus = useRef<HTMLElement | null>(null);
  const [category, setCategory] = useState<CategoryId>('all');
  const categories: Record<CategoryId, string> = {
    all: t('全部组件', 'All widgets'),
    tools: t('效率工具', 'Productivity'),
    reading: t('内容阅读', 'Reading'),
    developer: t('开发工具', 'Developer tools'),
  };
  const definitions = registry
    .widgets()
    .filter((definition) => category === 'all' || definition.category === category);
  function selectCategory(next: CategoryId, focus = false) {
    setCategory(next);
    if (focus) document.getElementById(`${id}-${next}`)?.focus();
  }
  return (
    <Dialog open={open} onOpenChange={onOpenChange} modal={false}>
      <DialogContent
        className="widget-gallery-drawer inset-x-0 top-auto bottom-0 left-0 max-w-none translate-x-0 translate-y-0 gap-0 rounded-none p-0 ring-0 sm:max-w-none data-open:animate-none data-closed:animate-none"
        showOverlay={false}
        showCloseButton={false}
        initialFocus={() => {
          returnFocus.current =
            document.activeElement instanceof HTMLElement ? document.activeElement : null;
          return true;
        }}
        finalFocus={() => {
          const active = document.activeElement;
          if (
            active instanceof HTMLElement &&
            active !== document.body &&
            !active.closest('.widget-gallery-drawer')
          )
            return false;
          const target = returnFocus.current?.isConnected
            ? returnFocus.current
            : document.querySelector<HTMLElement>('.workspace-grid');
          target?.focus({ preventScroll: true });
          return false;
        }}
      >
        <DialogTitle className="sr-only">{t('组件库', 'Widget library')}</DialogTitle>
        <DialogDescription className="sr-only">
          {t(
            '拖入工作台网格，或点击加号添加组件。',
            'Drag a widget into the workspace grid, or use its plus button to add it.',
          )}
        </DialogDescription>
        <aside className="wg-sidebar">
          <h2 className="wg-category-heading">{t('组件分类', 'Widget categories')}</h2>
          <div
            className="wg-categories"
            role="tablist"
            aria-label={t('组件分类', 'Widget categories')}
            aria-orientation="vertical"
          >
            {categoryIds.map((value, index) => {
              const Icon = categoryIcons[value];
              return (
                <button
                  type="button"
                  role="tab"
                  key={value}
                  id={`${id}-${value}`}
                  className="wg-category"
                  aria-selected={category === value}
                  aria-controls={`${id}-panel`}
                  tabIndex={category === value ? 0 : -1}
                  onClick={() => selectCategory(value)}
                  onKeyDown={(event) => {
                    const next =
                      event.key === 'ArrowDown' || event.key === 'ArrowRight'
                        ? (index + 1) % categoryIds.length
                        : event.key === 'ArrowUp' || event.key === 'ArrowLeft'
                          ? (index + categoryIds.length - 1) % categoryIds.length
                          : event.key === 'Home'
                            ? 0
                            : event.key === 'End'
                              ? categoryIds.length - 1
                              : null;
                    if (next !== null) {
                      event.preventDefault();
                      selectCategory(categoryIds[next]!, true);
                    }
                  }}
                >
                  <Icon size={16} aria-hidden="true" />
                  <span>{categories[value]}</span>
                </button>
              );
            })}
          </div>
        </aside>
        <section
          className="wg-panel"
          role="tabpanel"
          id={`${id}-panel`}
          aria-labelledby={`${id}-${category}`}
        >
          {definitions.length ? (
            <div className="wg-cards">
              {definitions.map((definition) => (
                <GalleryCard
                  key={definition.type}
                  definition={definition}
                  state={state}
                  disabled={disabled}
                  onAdd={onAdd}
                  onDragStart={onDragStart}
                  onDragEnd={onDragEnd}
                  language={language}
                />
              ))}
            </div>
          ) : (
            <p className="wg-empty">
              {t('此分类暂无可用组件', 'No widgets are available in this category')}
            </p>
          )}
        </section>
      </DialogContent>
    </Dialog>
  );
}

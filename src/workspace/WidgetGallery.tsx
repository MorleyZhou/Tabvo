import {
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type DragEvent,
  type RefObject,
} from 'react';
import { ArrowLeft, BookOpen, Check, Code2, LayoutGrid, Plus, Zap } from 'lucide-react';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '../components/ui/dialog';
import { Button } from '../components/ui/button';
import { WidgetArtwork } from '../components/WidgetArtwork';
import type { AnyWidgetDefinition, WidgetSize, WorkbenchState } from '../widget-system/contract';
import { useComponents } from '../widget-system/react';
import { formatWidgetSize } from '../widget-system/size';
import { useTabvo, useT } from '../ui/store';
import { WidgetPreview } from './WidgetPreview';
import { galleryPreviewGeometry } from './gallery-preview';
import { createGalleryPreview, galleryAvailability, gallerySize } from './gallery-state';
import './widget-gallery.css';

export interface WidgetGalleryProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  state: WorkbenchState;
  disabled?: boolean;
  onAdd: (componentType: string, sizeId: string) => void;
  onDragStart?: (event: DragEvent<HTMLElement>, componentType: string, sizeId: string) => void;
  onDragEnd?: () => void;
}
type Language = 'zh-CN' | 'en';
const categoryIds = ['all', 'tools', 'reading', 'developer'] as const;
type CategoryId = (typeof categoryIds)[number];
const categoryIcons = { all: LayoutGrid, tools: Zap, reading: BookOpen, developer: Code2 };
type Actions = Pick<
  WidgetGalleryProps,
  'state' | 'disabled' | 'onAdd' | 'onDragStart' | 'onDragEnd'
>;
export interface GalleryCardProps extends Actions {
  definition: AnyWidgetDefinition;
  language: Language;
  onOpen: (definition: AnyWidgetDefinition) => void;
  id?: string;
}

/** The library list uses only metadata: opening and adding are separate sibling buttons. */
export function GalleryCard({
  definition,
  state,
  disabled,
  language,
  onOpen,
  onAdd,
  onDragStart,
  onDragEnd,
  id,
}: GalleryCardProps) {
  const { atLimit } = galleryAvailability(definition, state);
  const size = gallerySize(definition);
  const title = definition.title[language];
  const unavailable = !!disabled || atLimit;
  const t = (zh: string, en: string) => (language === 'en' ? en : zh);
  const added =
    definition.multiplicity.mode === 'single'
      ? t('已添加', 'Already added')
      : t('已达数量上限', 'Instance limit reached');
  return (
    <article className="wg-catalog-item" data-component-type={definition.type}>
      <Button
        type="button"
        variant="ghost"
        className="wg-catalog-open"
        id={id}
        aria-label={t('查看' + title, 'About ' + title)}
        onClick={() => onOpen(definition)}
        draggable={!unavailable && !!onDragStart}
        onDragStart={(event) => {
          if (unavailable || !onDragStart) {
            event.preventDefault();
            return;
          }
          onDragStart(event, definition.type, size.id);
        }}
        onDragEnd={onDragEnd}
      >
        <WidgetArtwork
          icon={definition.icon}
          accent={definition.catalog?.accent ?? 'blue'}
          className="wg-list-artwork"
        />
        <strong>{title}</strong>
      </Button>
      <Button
        type="button"
        variant="ghost"
        size="icon-sm"
        className="wg-add"
        disabled={unavailable}
        aria-label={atLimit ? title + ' · ' + added : t('添加' + title, 'Add ' + title)}
        title={
          atLimit ? added : t('添加 ' + formatWidgetSize(size), 'Add ' + formatWidgetSize(size))
        }
        onClick={() => {
          if (!unavailable) onAdd(definition.type, size.id);
        }}
      >
        {atLimit ? <Check size={16} aria-hidden="true" /> : <Plus size={16} aria-hidden="true" />}
      </Button>
    </article>
  );
}

function GalleryShapePreview({
  definition,
  size,
  language,
}: {
  definition: AnyWidgetDefinition;
  size: WidgetSize;
  language: Language;
}) {
  const geometry = useMemo(
    () => galleryPreviewGeometry(size, 248, 176, 1.5),
    [size.columns, size.rows],
  );
  const geometryKey = size.columns + ':' + size.rows;
  const previewElement = useRef<HTMLDivElement | null>(null);
  const [measured, setMeasured] = useState<{ key: string; width: number } | null>(null);
  const preview = useMemo(() => createGalleryPreview(definition, size), [definition, size]);
  useEffect(() => {
    const element = previewElement.current;
    if (!element) return;
    const measure = () => {
      const width = element.getBoundingClientRect().width;
      if (width > 0)
        setMeasured((previous) =>
          previous?.key === geometryKey && previous.width === width
            ? previous
            : { key: geometryKey, width },
        );
    };
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, [geometryKey]);
  const scale =
    measured?.key === geometryKey
      ? Math.min(geometry.scale, measured.width / geometry.nativeWidth)
      : geometry.scale;
  return (
    <div
      ref={previewElement}
      className="wg-preview"
      style={{
        width: 'min(100%, ' + geometry.width + 'px)',
        aspectRatio: size.columns + ' / ' + size.rows,
      }}
    >
      <div
        className="wg-preview-content"
        style={{
          width: geometry.nativeWidth,
          height: geometry.nativeHeight,
          transform: 'translate(-50%, -50%) scale(' + scale + ')',
        }}
        inert
      >
        {preview ? (
          <WidgetPreview instance={preview} size={size} language={language} />
        ) : (
          <span className="wg-preview-state">
            {language === 'en' ? 'Preview unavailable' : '预览暂不可用'}
          </span>
        )}
      </div>
    </div>
  );
}

interface GalleryDetailProps extends Actions {
  definition: AnyWidgetDefinition;
  language: Language;
  onBack: () => void;
  backRef: RefObject<HTMLButtonElement | null>;
}
export function GalleryDetail({
  definition,
  state,
  disabled,
  language,
  onAdd,
  onDragStart,
  onDragEnd,
  onBack,
  backRef,
}: GalleryDetailProps) {
  const [selectedId, setSelectedId] = useState(() => gallerySize(definition).id);
  const size = gallerySize(definition, selectedId);
  const { atLimit } = galleryAvailability(definition, state);
  const unavailable = !!disabled || atLimit;
  const title = definition.title[language];
  const t = (zh: string, en: string) => (language === 'en' ? en : zh);
  const added =
    definition.multiplicity.mode === 'single'
      ? t('已添加', 'Already added')
      : t('已达数量上限', 'Instance limit reached');
  return (
    <div className="wg-details">
      <Button ref={backRef} variant="ghost" className="wg-back" onClick={onBack}>
        <ArrowLeft size={16} aria-hidden="true" />
        {t('组件库', 'Widget library')}
      </Button>
      <header className="wg-detail-heading">
        <WidgetArtwork
          icon={definition.icon}
          accent={definition.catalog?.accent ?? 'blue'}
          className="wg-detail-artwork"
        />
        <div className="wg-detail-copy">
          <h2>{title}</h2>
          <p>{definition.catalog?.description[language] ?? title}</p>
        </div>
        <Button
          type="button"
          className="wg-detail-add"
          disabled={unavailable}
          onClick={() => {
            if (!unavailable) onAdd(definition.type, size.id);
          }}
        >
          {atLimit ? <Check size={16} aria-hidden="true" /> : <Plus size={16} aria-hidden="true" />}
          {atLimit ? added : t('添加 ', 'Add ') + formatWidgetSize(size)}
        </Button>
      </header>
      <section aria-label={t('组件尺寸', 'Widget sizes')} className="wg-shapes">
        {definition.sizes.map((option) => (
          <article
            className="wg-shape"
            key={option.id}
            data-selected={size.id === option.id || undefined}
          >
            <div
              className="wg-shape-stage"
              role="img"
              aria-label={title + ' · ' + formatWidgetSize(option)}
              onClick={() => setSelectedId(option.id)}
              draggable={!unavailable && !!onDragStart}
              onDragStart={(event) => {
                if (unavailable || !onDragStart) {
                  event.preventDefault();
                  return;
                }
                setSelectedId(option.id);
                onDragStart(event, definition.type, option.id);
              }}
              onDragEnd={onDragEnd}
            >
              <GalleryShapePreview definition={definition} size={option} language={language} />
            </div>
            <Button
              type="button"
              variant="ghost"
              className="wg-shape-select"
              aria-pressed={size.id === option.id}
              onClick={() => setSelectedId(option.id)}
            >
              <span>{formatWidgetSize(option)}</span>
              {size.id === option.id && <Check size={14} aria-hidden="true" />}
            </Button>
          </article>
        ))}
      </section>
    </div>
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
  const language: Language = snapshot?.settings.language === 'en' ? 'en' : 'zh-CN';
  const id = useId(),
    returnFocus = useRef<HTMLElement | null>(null),
    panel = useRef<HTMLElement | null>(null),
    back = useRef<HTMLButtonElement | null>(null);
  const [category, setCategory] = useState<CategoryId>('all');
  const [detail, setDetail] = useState<{
    type: string;
    generation: number | undefined;
    visit: number;
  } | null>(null);
  const visit = useRef(0),
    openRef = useRef(open);
  openRef.current = open;
  const pendingFocus = useRef<{ kind: 'detail' | 'list'; type: string } | null>(null);
  const registryVersion = registry.getVersion();
  const detailDefinition =
    open && detail && registry.versionOf(detail.type) === detail.generation
      ? registry.getWidget(detail.type)
      : undefined;
  useLayoutEffect(() => {
    if (!open) {
      pendingFocus.current = null;
      setDetail(null);
      return;
    }
    if (detail && !detailDefinition) {
      pendingFocus.current = null;
      setDetail(null);
      const active = document.activeElement;
      if (
        !(active instanceof HTMLElement) ||
        active === document.body ||
        active.closest('.widget-gallery-drawer')
      )
        panel.current?.focus({ preventScroll: true });
      return;
    }
    const request = pendingFocus.current;
    if (!request) return;
    pendingFocus.current = null;
    const target =
      request.kind === 'detail' && detailDefinition
        ? back.current
        : document.getElementById(id + '-item-' + request.type);
    if (target?.isConnected) target.focus({ preventScroll: true });
    else panel.current?.focus({ preventScroll: true });
  }, [open, detail, detailDefinition, registryVersion, id]);
  const categories: Record<CategoryId, string> = {
    all: t('全部', 'All'),
    tools: t('效率工具', 'Productivity'),
    reading: t('内容阅读', 'Reading'),
    developer: t('开发工具', 'Developer tools'),
  };
  const definitions = registry
    .widgets()
    .filter((definition) => category === 'all' || definition.category === category);
  function changeOpen(next: boolean) {
    if (!next) {
      pendingFocus.current = null;
      setDetail(null);
    }
    onOpenChange(next);
  }
  function selectCategory(next: CategoryId, focus = false) {
    pendingFocus.current = null;
    setDetail(null);
    setCategory(next);
    if (focus) document.getElementById(id + '-' + next)?.focus();
  }
  function showDetails(definition: AnyWidgetDefinition) {
    if (!openRef.current || registry.getWidget(definition.type) !== definition) return;
    pendingFocus.current = { kind: 'detail', type: definition.type };
    setDetail({
      type: definition.type,
      generation: registry.versionOf(definition.type),
      visit: ++visit.current,
    });
    panel.current?.scrollTo({ top: 0 });
  }
  function actions(definition: AnyWidgetDefinition): Actions {
    return {
      state,
      disabled,
      onAdd: (type, sizeId) => {
        if (openRef.current && registry.getWidget(type) === definition) onAdd(type, sizeId);
      },
      onDragStart: onDragStart
        ? (event, type, sizeId) => {
            if (!openRef.current || registry.getWidget(type) !== definition) {
              event.preventDefault();
              return;
            }
            onDragStart(event, type, sizeId);
          }
        : undefined,
      onDragEnd,
    };
  }
  return (
    <Dialog open={open} onOpenChange={changeOpen} modal={false}>
      <DialogContent
        className="widget-gallery-drawer inset-x-0 top-auto bottom-0 left-0 max-w-none translate-x-0 translate-y-0 gap-0 rounded-none p-0 ring-0 sm:max-w-none data-open:animate-none data-closed:animate-none"
        showOverlay={false}
        showCloseButton={false}
        initialFocus={() => {
          if (!openRef.current) return false;
          const active = document.activeElement;
          if (
            active instanceof HTMLElement &&
            active !== document.body &&
            !active.closest('.widget-gallery-drawer')
          )
            returnFocus.current = active;
          return true;
        }}
        finalFocus={() => {
          if (openRef.current) return false;
          const active = document.activeElement;
          if (
            active instanceof HTMLElement &&
            active !== document.body &&
            !active.closest('.widget-gallery-drawer')
          )
            return false;
          const target =
            returnFocus.current?.isConnected &&
            !returnFocus.current.closest('.widget-gallery-drawer')
              ? returnFocus.current
              : document.querySelector<HTMLElement>('.workspace-grid');
          target?.focus({ preventScroll: true });
          return false;
        }}
      >
        <DialogTitle className="sr-only">{t('组件库', 'Widget library')}</DialogTitle>
        <DialogDescription className="sr-only">
          {t(
            '查看组件介绍与尺寸，点击加号或拖入工作台添加。',
            'Browse widget details and sizes. Add with the plus button or drag into the workspace.',
          )}
        </DialogDescription>
        <aside className="wg-sidebar">
          <h2 className="wg-category-heading">{t('组件库', 'Widget library')}</h2>
          <div
            className="wg-categories"
            role="tablist"
            aria-label={t('组件分类', 'Widget categories')}
            aria-orientation="vertical"
          >
            {categoryIds.map((value, index) => {
              const Icon = categoryIcons[value];
              return (
                <Button
                  type="button"
                  variant="ghost"
                  role="tab"
                  key={value}
                  id={id + '-' + value}
                  className="wg-category"
                  aria-selected={category === value}
                  aria-controls={id + '-panel'}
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
                </Button>
              );
            })}
          </div>
        </aside>
        <section
          ref={panel}
          tabIndex={-1}
          className="wg-panel"
          role="tabpanel"
          id={id + '-panel'}
          aria-labelledby={id + '-' + category}
        >
          {detailDefinition && detail ? (
            <GalleryDetail
              key={detail.type + ':' + detail.generation + ':' + detail.visit}
              definition={detailDefinition}
              language={language}
              backRef={back}
              {...actions(detailDefinition)}
              onBack={() => {
                pendingFocus.current = { kind: 'list', type: detail.type };
                setDetail(null);
              }}
            />
          ) : (
            <div className="wg-list">
              <h2 className="wg-list-heading">{categories[category]}</h2>
              {definitions.length ? (
                <div className="wg-cards">
                  {definitions.map((definition) => (
                    <GalleryCard
                      key={definition.type}
                      id={id + '-item-' + definition.type}
                      definition={definition}
                      language={language}
                      onOpen={showDetails}
                      {...actions(definition)}
                    />
                  ))}
                </div>
              ) : (
                <p className="wg-empty">
                  {t('此分类暂无可用组件', 'No widgets are available in this category')}
                </p>
              )}
            </div>
          )}
        </section>
      </DialogContent>
    </Dialog>
  );
}

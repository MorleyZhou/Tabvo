import { createElement, createRef, isValidElement, type ReactElement, type ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { Clock } from 'lucide-react';
import { describe, expect, it, vi } from 'vitest';
import type { WidgetDefinition, WorkbenchState } from '../src/widget-system/contract';

vi.mock('../src/ui/store', () => ({
  useTabvo: () => ({ snapshot: { settings: { language: 'zh-CN' } } }),
  useT: () => (zh: string) => zh,
}));
vi.mock('../src/widget-system/react', () => ({ useComponents: vi.fn() }));
const preview = vi.hoisted(() => vi.fn((_props: unknown) => null));
vi.mock('../src/workspace/WidgetPreview', () => ({ WidgetPreview: preview }));
import { GalleryCard, GalleryDetail } from '../src/workspace/WidgetGallery';

const widget: WidgetDefinition = {
  type: 'example',
  apiVersion: 1,
  title: { 'zh-CN': '示例', en: 'Example' },
  icon: Clock,
  category: 'tools',
  sizes: [
    { id: 'small', columns: 1, rows: 1 },
    { id: 'wide', columns: 4, rows: 2 },
  ],
  defaultSizeId: 'wide',
  multiplicity: { mode: 'single' },
  sidebar: { mode: 'none' },
  config: { version: 1, createDefault: () => ({}), parse: () => ({}) },
  load: vi.fn(async () => ({ View: () => null })),
};
const empty: WorkbenchState = { revision: 0, layout: [], instances: [] };
function actions(
  tree: ReactNode,
): ReactElement<{ disabled?: boolean; 'aria-label'?: string; onClick: () => void }>[] {
  if (Array.isArray(tree)) return tree.flatMap(actions);
  if (!isValidElement<{ children?: ReactNode; onClick?: () => void }>(tree)) return [];
  return [
    ...(typeof tree.props.onClick === 'function'
      ? [tree as ReactElement<{ onClick: () => void }>]
      : []),
    ...actions(tree.props.children),
  ];
}
function card(state = empty, disabled = false) {
  const onOpen = vi.fn(),
    onAdd = vi.fn();
  const props = { definition: widget, state, disabled, language: 'zh-CN' as const, onOpen, onAdd };
  return { props, onOpen, onAdd, entries: actions(GalleryCard(props)) };
}

describe('library icon card actions', () => {
  it('keeps opening details separate from adding the declared default size', () => {
    const result = card();
    expect(result.entries).toHaveLength(2);
    result.entries.find((entry) => entry.props['aria-label'] === '添加示例')!.props.onClick();
    expect(result.onOpen).not.toHaveBeenCalled();
    expect(result.onAdd).toHaveBeenCalledExactlyOnceWith('example', 'wide');
    result.entries.find((entry) => entry.props['aria-label'] === '查看示例')!.props.onClick();
    expect(result.onOpen).toHaveBeenCalledExactlyOnceWith(widget);
    expect(result.onAdd).toHaveBeenCalledExactlyOnceWith('example', 'wide');
  });
  it('keeps details available when a single-instance widget is already added', () => {
    const state: WorkbenchState = {
      ...empty,
      instances: [
        {
          instanceId: 'saved',
          componentType: 'example',
          sizeId: 'small',
          configVersion: 1,
          revision: 0,
          config: {},
        },
      ],
    };
    const result = card(state);
    expect(result.entries.filter((entry) => entry.props.disabled)).toHaveLength(1);
    for (const entry of result.entries) entry.props.onClick();
    expect(result.onOpen).toHaveBeenCalledTimes(1);
    expect(result.onAdd).not.toHaveBeenCalled();
  });
  it('renders a static square icon without loading any widget preview or business view', () => {
    preview.mockClear();
    const result = card();
    const html = renderToStaticMarkup(createElement(GalleryCard, result.props));
    expect(html).toContain('widget-artwork');
    expect(html.match(/<button\b/g)).toHaveLength(2);
    expect(html).not.toContain('wg-preview-content');
    expect(preview).not.toHaveBeenCalled();
    expect(widget.load).not.toHaveBeenCalled();
    expect(result.onOpen).not.toHaveBeenCalled();
    expect(result.onAdd).not.toHaveBeenCalled();
  });
  it('shows the introduction and every declared shape only after entering details', () => {
    preview.mockClear();
    const onAdd = vi.fn();
    const definition = {
      ...widget,
      catalog: {
        description: { 'zh-CN': '查看时间，安排日常。', en: 'Keep time.' },
        accent: 'blue' as const,
      },
    };
    const html = renderToStaticMarkup(
      createElement(GalleryDetail, {
        definition,
        state: empty,
        language: 'zh-CN',
        onAdd,
        onBack: vi.fn(),
        backRef: createRef<HTMLButtonElement>(),
      }),
    );
    expect(html).toContain('查看时间，安排日常。');
    expect(html).toContain('1×1');
    expect(html).toContain('4×2');
    expect(preview).toHaveBeenCalledTimes(2);
    expect(
      preview.mock.calls.map(
        ([props]) => (props as { instance: { sizeId: string } }).instance.sizeId,
      ),
    ).toEqual(['small', 'wide']);
    expect(onAdd).not.toHaveBeenCalled();
    expect(widget.load).not.toHaveBeenCalled();
  });
});

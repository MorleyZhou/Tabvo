import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { Clock } from 'lucide-react';
import { WidgetArtwork } from '../src/components/WidgetArtwork';
import { ComponentRegistry } from '../src/widget-system/registry';
import type {
  ComponentModule,
  WidgetDefinition,
  WidgetCatalogAccent,
} from '../src/widget-system/contract';
import clock from '../src/widgets/clock';

const modules = Object.values(
  import.meta.glob<ComponentModule>('../src/widgets/*/index.ts', {
    eager: true,
    import: 'default',
  }),
);
const accents: readonly WidgetCatalogAccent[] = [
  'blue',
  'indigo',
  'violet',
  'pink',
  'orange',
  'yellow',
  'green',
  'teal',
  'slate',
];
function plugin(catalog?: unknown): ComponentModule {
  return {
    id: 'third-party',
    widget: {
      ...clock.widget,
      type: 'third-party',
      catalog: catalog as WidgetDefinition['catalog'],
    },
  };
}

describe('optional widget catalog metadata', () => {
  it('keeps external widgets without catalog metadata registerable', () => {
    const registry = new ComponentRegistry();
    registry.register(plugin());
    expect(registry.getWidget('third-party')?.catalog).toBeUndefined();
    expect(registry.getWidget('third-party')?.sizes).toEqual(clock.widget.sizes);
  });

  it.each(accents)(
    'accepts bilingual discovery metadata using %s without rewriting the input',
    (accent) => {
      const registry = new ComponentRegistry();
      const catalog = { description: { 'zh-CN': ' 组件说明 ', en: ' Description ' }, accent };
      const before = structuredClone(catalog);
      registry.register(plugin(catalog));
      expect(registry.getWidget('third-party')?.catalog).toEqual(before);
      expect(catalog).toEqual(before);
    },
  );

  it.each([
    null,
    false,
    [],
    {},
    { description: null, accent: 'blue' },
    { description: [], accent: 'blue' },
    { description: { en: 'Description' }, accent: 'blue' },
    { description: { 'zh-CN': '说明' }, accent: 'blue' },
    { description: { 'zh-CN': ' \n\t', en: 'Description' }, accent: 'blue' },
    { description: { 'zh-CN': '说明', en: '  ' }, accent: 'blue' },
    { description: { 'zh-CN': 7, en: 'Description' }, accent: 'blue' },
    { description: { 'zh-CN': '说明', en: 'Description' } },
    { description: { 'zh-CN': '说明', en: 'Description' }, accent: 'red' },
    { description: { 'zh-CN': '说明', en: 'Description' }, accent: 'Blue' },
  ])('rejects malformed catalog metadata atomically: %j', (catalog) => {
    const registry = new ComponentRegistry();
    const changed = vi.fn();
    registry.subscribe(changed);
    expect(() => registry.register(plugin(catalog))).toThrow(/catalog/i);
    expect(registry.get('third-party')).toBeUndefined();
    expect(registry.getVersion()).toBe(0);
    expect(changed).not.toHaveBeenCalled();
    registry.register(plugin());
    expect(registry.getWidget('third-party')).toBeDefined();
  });
});

describe('built-in widget discovery', () => {
  it('gives all nine workbench widgets bilingual descriptions and distinct accent identities', () => {
    const registry = new ComponentRegistry();
    modules.forEach((module) => registry.register(module));
    const widgets = registry.widgets();
    expect(widgets.map((widget) => widget.type).sort()).toEqual([
      'calculator',
      'calendar',
      'clock',
      'countdown',
      'focus',
      'notes',
      'search',
      'text-tools',
      'todos',
    ]);
    for (const widget of widgets) {
      expect(widget.catalog?.description['zh-CN'].trim(), widget.type).toBeTruthy();
      expect(widget.catalog?.description.en.trim(), widget.type).toBeTruthy();
      expect(accents).toContain(widget.catalog?.accent);
    }
    expect(new Set(widgets.map((widget) => widget.catalog?.accent)).size).toBe(widgets.length);
    expect(registry.get('favorites')?.widget).toBeUndefined();
    expect(
      registry
        .getDefaultWorkbench()
        .instances.map((instance) => instance.componentType)
        .sort(),
    ).toEqual(['clock', 'notes', 'search']);
  });

  it('renders artwork independently of module loading or business previews', () => {
    for (const widget of modules.flatMap((module) => (module.widget ? [module.widget] : []))) {
      const html = renderToStaticMarkup(
        createElement(WidgetArtwork, {
          icon: widget.icon,
          accent: widget.catalog?.accent,
          className: 'size-16',
        }),
      );
      expect(html).toContain('aria-hidden="true"');
      expect(html).toContain('size-16');
      expect(html.match(/<svg\b/g)).toHaveLength(1);
      expect(html).not.toMatch(/<(button|input|a|img)\b/);
      expect(html).not.toContain(widget.title.en);
    }
    expect(renderToStaticMarkup(createElement(WidgetArtwork, { icon: Clock }))).toContain(
      'data-accent="slate"',
    );
  });
});

import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import type { WidgetHostContext, WidgetInstance } from '../src/widget-system/contract';
import { searchDefinition } from '../src/widgets/search';
import type { SearchConfig } from '../src/widgets/search/config';
import { Preview, View } from '../src/widgets/search/implementation';

vi.mock('../src/ui/store', () => ({ useT: () => (_zh: string, en: string) => en }));
vi.mock('../src/platform/browser', () => ({ searchWeb: vi.fn(async () => {}) }));

const instance: WidgetInstance<SearchConfig> = {
  instanceId: 'search',
  componentType: 'search',
  sizeId: 'compact',
  configVersion: 1,
  revision: 0,
  config: { engine: 'bing' },
};
const ctx: WidgetHostContext<SearchConfig> = {
  language: 'en',
  editing: false,
  visibility: 'active',
  signal: new AbortController().signal,
  updateConfig: async () => {},
  requestSize: async () => {},
  openSidebar: async () => {},
  reportError: vi.fn(),
};
const compact = searchDefinition.sizes.find((size) => size.id === 'compact')!;

describe('component-owned search sizes', () => {
  it('adds a one-cell entry while preserving the existing form geometry and selected engine', () => {
    expect(compact).toMatchObject({ columns: 1, rows: 1 });
    const size = searchDefinition.sizes.find((size) => size.id === '3x1')!;
    expect(size).toMatchObject({ columns: 6, rows: 2 });
    expect(searchDefinition.defaultSizeId).toBe('3x1');
    const html = renderToStaticMarkup(createElement(View, { instance, size, ctx }));
    expect(html).toContain('role="search"');
    expect(html).toContain('title="Bing"');
    expect(instance.config).toEqual({ engine: 'bing' });
  });

  it('keeps the compact form closed initially and disables its entry during layout editing', () => {
    const html = renderToStaticMarkup(createElement(View, { instance, size: compact, ctx }));
    expect(html).toContain('aria-label="Search"');
    expect(html).not.toContain('<input');
    const editing = renderToStaticMarkup(
      createElement(View, {
        instance,
        size: compact,
        ctx: { ...ctx, editing: true },
      }),
    );
    expect(editing).toMatch(/<button[^>]*disabled/);
  });

  it('renders a noninteractive compact preview without mounting a form', () => {
    const html = renderToStaticMarkup(
      createElement(Preview, { instance, size: compact, language: 'en' }),
    );
    expect(html).toContain('Search');
    expect(html).not.toMatch(/<(button|input|form|a)\b/);
  });
});

import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { ComponentRegistry } from '../src/widget-system/registry';
import module, { textToolsDefinition } from '../src/widgets/text-tools';
import { parseTextToolsConfig, textToolsConfig } from '../src/widgets/text-tools/config';
import { DiffResult, TextToolsPage } from '../src/widgets/text-tools/DocumentPage';
import { Preview } from '../src/widgets/text-tools/implementation';
import { compareLines } from '../src/widgets/text-tools/helpers';

describe('local text tools module boundaries', () => {
  it('keeps only a validated default-tool preference, never working text', () => {
    const first = textToolsConfig.createDefault(),
      second = textToolsConfig.createDefault();
    first.defaultTool = 'diff';
    expect(second).toEqual({ defaultTool: 'json' });
    expect(parseTextToolsConfig({ defaultTool: 'uuid' })).toEqual({ defaultTool: 'uuid' });
    for (const value of [
      null,
      [],
      {},
      { defaultTool: 'command' },
      { defaultTool: 'json', input: 'private' },
      { defaultTool: 'json', output: 'private' },
    ])
      expect(() => parseTextToolsConfig(value)).toThrow();
  });
  it('keeps compact widget instances independent without changing the default homepage', () => {
    const registry = new ComponentRegistry();
    registry.register(module);
    expect(registry.getDefaultWorkbench()).toEqual({
      gridVersion: 2,
      revision: 0,
      instances: [],
      layout: [],
    });
    const instance = {
      instanceId: 'tools-one',
      componentType: 'text-tools',
      sizeId: 'compact',
      configVersion: 1,
      revision: 0,
      config: textToolsConfig.createDefault(),
    };
    const state = registry.validateWorkbench({
      gridVersion: 2,
      revision: 0,
      instances: [
        instance,
        {
          ...instance,
          instanceId: 'tools-two',
          sizeId: 'compact',
          config: { defaultTool: 'diff' },
        },
      ],
      layout: [
        { instanceId: 'tools-one', x: 0, y: 0, width: 1, height: 1 },
        { instanceId: 'tools-two', x: 1, y: 0, width: 1, height: 1 },
      ],
    });
    expect(state.instances).toHaveLength(2);
    expect(state.instances.map((item) => item.config)).toEqual([
      { defaultTool: 'json' },
      { defaultTool: 'diff' },
    ]);
    expect(module.sidebar?.id).toBe('text-tools');
    expect(textToolsDefinition.defaultSizeId).toBe('compact');
    expect(textToolsDefinition.sizes).toEqual([{ id: 'compact', columns: 1, rows: 1 }]);
    expect(textToolsDefinition.sidebar).toMatchObject({
      mode: 'list',
      viewId: 'text-tools',
      projectionId: 'text-tools.tools',
    });
  });
  it('shows malicious comparison source only as escaped text, never executable markup', () => {
    const result = compareLines('<script>alert(1)</script>', '<img src=x onerror=alert(2)>');
    const html = renderToStaticMarkup(createElement(DiffResult, { result, language: 'en' }));
    expect(html).toContain('&lt;script&gt;alert(1)&lt;/script&gt;');
    expect(html).toContain('&lt;img src=x onerror=alert(2)&gt;');
    expect(html).not.toMatch(/<(script|img)\b/);
  });
  it('renders document and previews without input-derived actions or side effects', () => {
    const document = renderToStaticMarkup(
      createElement(TextToolsPage, { initialTool: 'uuid', language: 'en' }),
    );
    expect(document).toContain('Generate UUID');
    expect(document).not.toContain('<select');
    expect(document).not.toMatch(/[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-/);
    for (const size of textToolsDefinition.sizes) {
      const preview = renderToStaticMarkup(
        createElement(Preview, {
          instance: {
            instanceId: 'tools',
            componentType: 'text-tools',
            sizeId: size.id,
            revision: 0,
            configVersion: 1,
            config: textToolsConfig.createDefault(),
          },
          size,
          language: 'en',
        }),
      );
      expect(preview).toContain('Text tools');
      expect(preview).not.toMatch(/<(button|input|select|textarea|a)\b/);
    }
  });
});

import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { WidgetHostContext, WidgetInstance } from '../src/widget-system/contract';
import { calculatorDefinition } from '../src/widgets/calculator';
import { createCalculatorConfig, type CalculatorConfig } from '../src/widgets/calculator/config';
import { CalculatorFace } from '../src/widgets/calculator/CalculatorFace';
import { Preview, Settings, View } from '../src/widgets/calculator/implementation';
import { DocumentPage } from '../src/widgets/calculator/DocumentPage';
import { CalculatorHistoryPanel } from '../src/widgets/calculator/view';

const native = vi.hoisted(() => ({ panel: vi.fn(async () => {}), navigate: vi.fn() }));
vi.mock('wxt/browser', () => ({ browser: {} }));
vi.mock('../src/platform/browser', () => ({
  openSidebarView: native.panel,
  publishSidebarView: vi.fn(async () => {}),
  updateBrowserContextWindow: vi.fn(),
}));
vi.mock('../src/workspace/navigation', () => ({ navigateWorkspace: native.navigate }));

vi.mock('../src/ui/store', () => ({
  useT: () => (_zh: string, en: string) => en,
  useTabvo: () => ({ snapshot: { settings: { language: 'en', workbench: { instances: [] } } } }),
  repository: { updateWidgetConfig: vi.fn() },
  notice: vi.fn(),
  act: vi.fn(),
  translate: (_zh: string, en: string) => en,
}));
const ctx: WidgetHostContext<CalculatorConfig> = {
  language: 'en',
  editing: false,
  visibility: 'active',
  signal: new AbortController().signal,
  updateConfig: vi.fn(async () => {}),
  requestSize: vi.fn(async () => {}),
  openSidebar: vi.fn(async () => {}),
  reportError: vi.fn(),
};
function instance(
  sizeId = 'compact',
  config = createCalculatorConfig(),
): WidgetInstance<CalculatorConfig> {
  return {
    instanceId: 'calculator-one',
    componentType: 'calculator',
    configVersion: 1,
    revision: 0,
    sizeId,
    config,
  };
}
function render(sizeId: string, config = createCalculatorConfig(), context = ctx) {
  return renderToStaticMarkup(
    createElement(View, {
      instance: instance(sizeId, config),
      size: calculatorDefinition.sizes.find((value) => value.id === sizeId)!,
      ctx: context,
    }),
  );
}
beforeEach(() => vi.clearAllMocks());

describe('calculator component-owned layouts', () => {
  it.each(['compact'])(
    'keeps %s compact and opens the full calculator through the host',
    (sizeId) => {
      const markup = render(sizeId);
      expect(markup).toContain('aria-label="Calculator"');
      expect(markup).toContain('workspace-widget-icon');
      expect(markup).not.toMatch(/<(input|select)\b/);
      expect(markup).not.toContain('Calculator keypad');
      const button = View({
        instance: instance(sizeId),
        size: calculatorDefinition.sizes.find((value) => value.id === sizeId)!,
        ctx,
      });
      (button.props.onClick as () => void)();
      expect(native.panel).toHaveBeenCalledOnce();
      expect(native.navigate).toHaveBeenCalledOnce();
      expect(ctx.updateConfig).not.toHaveBeenCalled();
    },
  );

  it('disables compact launch while editing, suspended, or disposed', () => {
    const aborted = new AbortController();
    aborted.abort();
    for (const context of [
      { ...ctx, editing: true },
      { ...ctx, visibility: 'suspended' as const },
      { ...ctx, signal: aborted.signal },
    ]) {
      const button = View({
        instance: instance(),
        size: calculatorDefinition.sizes[0],
        ctx: context,
      });
      (button.props.onClick as () => void)();
      expect(button.props.disabled).toBe(true);
    }
    expect(ctx.openSidebar).not.toHaveBeenCalled();
    expect(native.panel).not.toHaveBeenCalled();
  });

  it('retains directly usable expression, result and keyboard on the 4×5 expanded widget', () => {
    const markup = render('expanded');
    expect(markup).toContain('aria-label="Expression"');
    expect(markup).toContain('aria-label="Copy result"');
    expect(markup).toContain('aria-label="Calculator keypad"');
    expect(markup).toContain('aria-label="Change sign"');
    expect(markup).toContain('aria-label="All clear"');
    expect(markup).toContain('aria-label="Backspace"');
    expect(markup).toContain('aria-pressed="true"');
    expect(markup).toContain('aria-label="Open full calculator"');
    expect(markup).toContain('10% = 0.1');
    expect(ctx.updateConfig).not.toHaveBeenCalled();
  });

  it('presents two editable conversion values with unit menus and an explicit swap action', () => {
    const config: CalculatorConfig = {
      mode: 'converter',
      category: 'temperature',
      fromUnit: 'c',
      toUnit: 'f',
    };
    const save = vi.fn(async () => {});
    const markup = renderToStaticMarkup(
      createElement(CalculatorFace, {
        config,
        revision: 0,
        language: 'en',
        onPreferences: save,
        reportError: vi.fn(),
      }),
    );
    expect(markup).toContain('aria-label="From value"');
    expect(markup).toContain('aria-label="To value"');
    expect(markup).toContain('aria-label="From unit"');
    expect(markup).toContain('aria-label="To unit"');
    expect(markup).toContain('aria-label="Swap values and units"');
    expect(markup).toContain('aria-label="Conversion category"');
    expect(markup).not.toContain('<select');
    expect(markup).not.toContain('value="0"');
    expect(markup).toContain('temporary history');
    expect(save).not.toHaveBeenCalled();
  });

  it.each(['compact', 'expanded'])('uses a noninteractive preview for %s', (sizeId) => {
    const config: CalculatorConfig = {
      mode: 'converter',
      category: 'temperature',
      fromUnit: 'c',
      toUnit: 'f',
    };
    const markup = renderToStaticMarkup(
      createElement(Preview, {
        instance: instance(sizeId, config),
        size: calculatorDefinition.sizes.find((value) => value.id === sizeId)!,
        language: 'en',
      }),
    );
    expect(markup).not.toMatch(/<(button|input|select)\b/);
    if (sizeId === 'expanded') {
      expect(markup).toContain('°C');
      expect(markup).toContain('°F');
      expect(markup).toContain('33.8');
    } else expect(markup).toContain('Calculator');
  });

  it('does not submit settings during render', () => {
    const save = vi.fn(async () => {});
    renderToStaticMarkup(
      createElement(Settings, {
        value: createCalculatorConfig(),
        onSave: save,
        onCancel: () => {},
      }),
    );
    expect(save).not.toHaveBeenCalled();
  });
  it('renders a shared compact widget icon, complete document, and history-only sidebar', () => {
    const compact = renderToStaticMarkup(
      createElement(View, {
        instance: instance('compact'),
        size: calculatorDefinition.sizes[0],
        ctx,
      }),
    );
    expect(compact).toContain('workspace-widget-icon');
    expect(compact).not.toContain('arrow-up-right');
    expect(compact).not.toContain('<input');
    const page = renderToStaticMarkup(
      createElement(DocumentPage, {
        route: {
          kind: 'new-component',
          componentType: 'calculator',
          sidebarLink: { token: 'session' },
        },
      }),
    );
    expect(page).toContain('aria-label="Calculator workspace"');
    expect(page).toContain('aria-label="Expression"');
    expect(page).toContain('aria-label="Calculator keypad"');
    expect(page).not.toContain('durable encrypted');
    const sidebar = renderToStaticMarkup(
      createElement(CalculatorHistoryPanel, { scope: { token: 'session' }, params: {} }),
    );
    expect(sidebar).toContain('aria-label="Calculation history"');
    expect(sidebar).not.toContain('Calculator keypad');
    expect(sidebar).not.toContain('aria-label="Expression"');
    expect(sidebar).toContain('History lasts only for this browser session');
    expect(native.panel).not.toHaveBeenCalled();
  });
});

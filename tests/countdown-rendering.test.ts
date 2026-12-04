import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { WidgetHostContext, WidgetInstance } from '../src/widget-system/contract';
import { ComponentRegistry } from '../src/widget-system/registry';
import countdownModule, { countdownDefinition } from '../src/widgets/countdown';
import type { CountdownConfig } from '../src/widgets/countdown/config';
import { Preview, View } from '../src/widgets/countdown/implementation';
vi.mock('../src/ui/store', () => ({
  useT: () => (zh: string) => zh,
  useTabvo: () => ({ snapshot: { settings: { language: 'zh-CN' } } }),
}));

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date('2026-01-01T10:30:00Z'));
});
afterEach(() => vi.useRealTimers());

const context: WidgetHostContext<CountdownConfig> = {
  language: 'zh-CN',
  editing: false,
  visibility: 'active',
  signal: new AbortController().signal,
  updateConfig: async () => {},
  requestSize: async () => {},
  openSidebar: async () => {},
  reportError: () => {},
};
function render(config: CountdownConfig, sizeId: string, preview = false) {
  const instance: WidgetInstance<CountdownConfig> = {
    instanceId: 'trip',
    componentType: 'countdown',
    sizeId,
    configVersion: 1,
    revision: 0,
    config,
  };
  const size = countdownDefinition.sizes.find((entry) => entry.id === sizeId)!;
  return renderToStaticMarkup(
    preview
      ? createElement(Preview, { instance, size, language: 'zh-CN' })
      : createElement(View, { instance, size, ctx: context }),
  );
}
const text = (markup: string) => markup.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');

describe('countdown card meaning', () => {
  it.each(['1x1', '2x1'])(
    'keeps the selected date and actual zone visible despite a misleading title in %s',
    (size) => {
      const markup = render(
        { title: '纽约旅行', targetDate: '2026-01-02', timeZone: 'Pacific/Kiritimati' },
        size,
      );
      const content = text(markup);
      expect(content).toContain('纽约旅行');
      expect(content).toContain('就是今天');
      expect(content).toContain('2026-01-02');
      expect(content).toContain('Pacific/Kiritimati');
      expect(content).not.toContain('还有 0 天');
    },
  );

  it('distinguishes upcoming and past days without turning a past event into another countdown', () => {
    expect(text(render({ title: '', targetDate: '2026-01-02', timeZone: 'UTC' }, '1x1'))).toContain(
      '还有 1 天',
    );
    expect(text(render({ title: '', targetDate: '2025-12-30', timeZone: 'UTC' }, '2x1'))).toContain(
      '已过去 2 天',
    );
  });

  it('renders previews without actions or background refreshes', () => {
    const markup = render(
      { title: '出发', targetDate: '2026-01-02', timeZone: 'UTC' },
      '2x1',
      true,
    );
    expect(text(markup)).toContain('还有 1 天');
    expect(markup).not.toMatch(/<(button|input|select|a)\b/);
    expect(vi.getTimerCount()).toBe(0);
  });
  it('shows compact calendar-day meaning without mounting controls or mutating the target', () => {
    const config = { title: '出发', targetDate: '2026-01-02', timeZone: 'UTC' };
    const markup = render(config, 'compact');
    expect(text(markup)).toContain('1 天');
    expect(text(markup)).toContain('出发');
    expect(markup.match(/<button\b/g)).toHaveLength(1);
    expect(markup).toContain('2026-01-02');
    const preview = render(config, 'compact', true);
    expect(preview).not.toMatch(/<(button|input|select|a)\b/);
    expect(config).toEqual({ title: '出发', targetDate: '2026-01-02', timeZone: 'UTC' });
    expect(vi.getTimerCount()).toBe(0);
  });

  it('can register as an opt-in module without adding itself to the initial workbench', () => {
    const registry = new ComponentRegistry();
    registry.register(countdownModule);
    expect(registry.getWidget('countdown')).toBe(countdownDefinition);
    expect(registry.getDefaultWorkbench()).toEqual({
      gridVersion: 2,
      revision: 0,
      instances: [],
      layout: [],
    });
  });
});

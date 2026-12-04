import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { WidgetHostContext, WidgetInstance } from '../src/widget-system/contract';
import { focusDefinition } from '../src/widgets/focus';
import { createFocusConfig, type FocusConfig } from '../src/widgets/focus/config';
import { Preview, Settings, View } from '../src/widgets/focus/implementation';

vi.mock('../src/ui/store', () => ({ useT: () => (_zh: string, en: string) => en }));

const now = 1_000_000;
const ctx: WidgetHostContext<FocusConfig> = {
  language: 'en',
  editing: false,
  visibility: 'active',
  signal: new AbortController().signal,
  updateConfig: vi.fn(async () => {}),
  requestSize: vi.fn(async () => {}),
  openSidebar: vi.fn(async () => {}),
  reportError: vi.fn(),
};
const instance = (sizeId = '2x1'): WidgetInstance<FocusConfig> => ({
  instanceId: 'reading-focus',
  componentType: 'focus',
  sizeId,
  revision: 0,
  configVersion: 1,
  config: { ...createFocusConfig(), label: 'Reading', status: 'running', endsAt: now + 60_000 },
});
const text = (markup: string) => markup.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(now);
  vi.clearAllMocks();
});
afterEach(() => {
  vi.clearAllTimers();
  vi.useRealTimers();
});

describe('focus widget rendering', () => {
  it.each(['1x1', '2x1'])(
    'renders a static, side-effect-free %s preview independent of a running deadline',
    (sizeId) => {
      const props = {
        instance: instance(sizeId),
        size: focusDefinition.sizes.find((size) => size.id === sizeId)!,
        language: 'en' as const,
      };
      const before = renderToStaticMarkup(createElement(Preview, props));
      vi.setSystemTime(now + 30 * 60_000);
      const later = renderToStaticMarkup(createElement(Preview, props));
      expect(later).toBe(before);
      expect(text(later)).toContain('Reading');
      expect(text(later)).toContain('25:00');
      expect(text(later)).toContain('Start');
      expect(later).not.toContain('<button');
      expect(vi.getTimerCount()).toBe(0);
      expect(ctx.updateConfig).not.toHaveBeenCalled();
    },
  );

  it('derives completion after a long absence without committing an extra config', () => {
    const current = instance();
    vi.setSystemTime(now + 60_001);
    const markup = renderToStaticMarkup(
      createElement(View, { instance: current, size: focusDefinition.sizes[1], ctx }),
    );
    expect(text(markup)).toContain('00:00');
    expect(text(markup)).toContain('Complete');
    expect(text(markup)).toContain('Restart');
    expect(markup).toContain('role="timer"');
    expect(current.config.status).toBe('running');
    expect(ctx.updateConfig).not.toHaveBeenCalled();
    expect(vi.getTimerCount()).toBe(0);
  });
  it('shows the persisted deadline in compact size, with a static preview and no background writes', () => {
    const current = instance('compact');
    const size = focusDefinition.sizes.find((entry) => entry.id === 'compact')!;
    const markup = renderToStaticMarkup(createElement(View, { instance: current, size, ctx }));
    expect(text(markup)).toContain('01:00');
    expect(markup.match(/<button\b/g)).toHaveLength(1);
    const preview = renderToStaticMarkup(
      createElement(Preview, { instance: current, size, language: 'en' }),
    );
    expect(text(preview)).toContain('25:00');
    expect(preview).not.toContain('<button');
    expect(ctx.updateConfig).not.toHaveBeenCalled();
    expect(vi.getTimerCount()).toBe(0);
  });
  it.each([
    { editing: true },
    { visibility: 'suspended' as const },
    { signal: AbortSignal.abort() },
  ])('disables the compact timer entrance when interaction is unavailable: %j', (blocked) => {
    const markup = renderToStaticMarkup(
      createElement(View, {
        instance: instance('compact'),
        size: focusDefinition.sizes.find((entry) => entry.id === 'compact')!,
        ctx: { ...ctx, ...blocked },
      }),
    );
    expect(markup.match(/<button\b[^>]*>/)?.[0]).toContain('disabled');
  });

  it('makes settings reset semantics explicit and locks the duration of a running session', () => {
    const onSave = vi.fn(async () => {});
    const markup = renderToStaticMarkup(
      createElement(Settings, { value: instance().config, onSave, onCancel: () => {} }),
    );
    const duration = markup.match(/<input\b[^>]*type="number"[^>]*>/)?.[0];
    expect(duration).toContain('disabled');
    expect(text(markup)).toContain('Save and reset');
    expect(text(markup)).toContain('There is no reminder while the page is closed');
    expect(onSave).not.toHaveBeenCalled();
  });
});

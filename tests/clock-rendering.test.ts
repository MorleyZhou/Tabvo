import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { WidgetHostContext, WidgetInstance } from '../src/widget-system/contract';
import { clockDefinition } from '../src/widgets/clock';
import type { ClockConfig } from '../src/widgets/clock/config';
import { Preview, View } from '../src/widgets/clock/implementation';

const ctx: WidgetHostContext<ClockConfig> = {
  language: 'en',
  editing: false,
  visibility: 'active',
  signal: new AbortController().signal,
  updateConfig: async () => {},
  requestSize: async () => {},
  openSidebar: async () => {},
  reportError: () => {},
};

function render(sizeId: string, preview = false) {
  const size = clockDefinition.sizes.find((value) => value.id === sizeId)!;
  const instance: WidgetInstance<ClockConfig> = {
    instanceId: 'new-york',
    componentType: 'clock',
    sizeId,
    configVersion: clockDefinition.config.version,
    revision: 0,
    config: { timeZone: 'America/New_York', hourCycle: 'h12', label: 'Tokyo office' },
  };
  return renderToStaticMarkup(
    preview
      ? createElement(Preview, { instance, size, language: 'en' })
      : createElement(View, { instance, size, ctx }),
  );
}
const text = (markup: string) => markup.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date('2026-01-01T02:00:05Z'));
});
afterEach(() => vi.useRealTimers());

describe('component-owned clock size content', () => {
  it.each(['1x1', '1x2', '2x2', '3x1', '4x1'])(
    'keeps the configured zone visible in the %s card and preview despite a different custom label',
    (sizeId) => {
      for (const preview of [false, true]) {
        const content = text(render(sizeId, preview));
        expect(content).toContain('Tokyo office');
        expect(content).toContain('New York');
        expect(content).toContain('UTC-5');
        expect(content).toContain('PM');
      }
    },
  );

  it('keeps the smallest clock concise while larger cards retain the date in their own zone', () => {
    const compact = text(render('1x1'));
    expect(compact).toContain('09:00');
    expect(compact).not.toContain('December');
    expect(compact).not.toContain('Wednesday');
    for (const size of ['1x2', '2x2', '3x1', '4x1']) {
      expect(text(render(size))).toContain('December 31');
      expect(text(render(size))).toContain('Wednesday');
    }
  });

  it('keeps the vertical time accessible as one value and reserves seconds for the widest clock', () => {
    expect(render('1x2')).toContain('aria-label="09:00"');
    expect(text(render('2x2'))).toContain('09:00');
    expect(text(render('2x2'))).not.toContain('09:00:05');
    expect(text(render('4x1'))).toContain('09:00:05');
  });

  it('keeps the new one-cell clock in its configured date and hour cycle without reusing the old size', () => {
    expect(clockDefinition.sizes.find((size) => size.id === 'compact')).toMatchObject({
      columns: 1,
      rows: 1,
    });
    expect(clockDefinition.sizes.find((size) => size.id === '1x1')).toMatchObject({
      columns: 2,
      rows: 2,
    });
    expect(clockDefinition.defaultSizeId).toBe('3x1');
    for (const preview of [false, true]) {
      const html = render('compact', preview);
      expect(text(html)).toContain('09:00 PM');
      expect(text(html)).toContain('12/31');
      expect(text(html)).toContain('UTC-5');
      expect(html).toContain('New York · UTC-5');
      expect(html).not.toMatch(/<(button|input|a)\b/);
    }
  });
  it('keeps same-labeled compact clocks visibly distinct through live DST-aware offsets', () => {
    const size = clockDefinition.sizes.find((entry) => entry.id === 'compact')!;
    const show = (timeZone: string) => {
      const instance: WidgetInstance<ClockConfig> = {
        instanceId: timeZone.replaceAll('/', '-'),
        componentType: 'clock',
        sizeId: 'compact',
        configVersion: 1,
        revision: 0,
        config: { timeZone, hourCycle: 'h23', label: 'Office' },
      };
      return text(renderToStaticMarkup(createElement(View, { instance, size, ctx })));
    };
    expect(show('America/New_York')).toContain('Office');
    expect(show('America/New_York')).toContain('UTC-5');
    expect(show('Asia/Tokyo')).toContain('UTC+9');
    vi.setSystemTime(new Date('2026-07-01T02:00:00Z'));
    expect(show('America/New_York')).toContain('UTC-4');
  });
});

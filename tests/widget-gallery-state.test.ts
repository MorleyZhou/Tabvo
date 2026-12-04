import { describe, expect, it, vi } from 'vitest';
import { Clock } from 'lucide-react';
import type {
  WidgetDefinition,
  WidgetInstance,
  WorkbenchState,
} from '../src/widget-system/contract';
import {
  createGalleryPreview,
  galleryAvailability,
  gallerySize,
} from '../src/workspace/gallery-state';

function definition(
  patch: Partial<WidgetDefinition<{ label: string }>> = {},
): WidgetDefinition<{ label: string }> {
  return {
    type: 'sample',
    apiVersion: 1,
    title: { 'zh-CN': '示例', en: 'Sample' },
    icon: Clock,
    category: 'tools',
    sizes: [
      { id: 'small', columns: 1, rows: 1 },
      { id: 'large', columns: 4, rows: 2 },
    ],
    defaultSizeId: 'large',
    multiplicity: { mode: 'multiple' },
    sidebar: { mode: 'none' },
    config: {
      version: 1,
      createDefault: () => ({ label: 'Sample' }),
      parse: (value) => value as { label: string },
    },
    load: vi.fn(async () => ({ View: () => null })),
    ...patch,
  };
}
function state(types: string[]): WorkbenchState {
  return {
    revision: 2,
    layout: [],
    instances: types.map((type, index): WidgetInstance => ({
      instanceId: `saved-${index}`,
      componentType: type,
      sizeId: 'small',
      configVersion: 1,
      revision: 1,
      config: { label: 'Private' },
    })),
  };
}

describe('widget library choices', () => {
  it('quick-add keeps the module default while detail browsing may select any declared shape', () => {
    const widget = definition();
    expect(gallerySize(widget).id).toBe('large');
    expect(gallerySize(widget, 'small').id).toBe('small');
    expect(gallerySize(widget, 'retired').id).toBe('large');
    expect(widget.defaultSizeId).toBe('large');
  });
  it('counts only this module and enforces single and bounded multiple instances', () => {
    const saved = state(['sample', 'other']);
    const before = structuredClone(saved);
    expect(galleryAvailability(definition(), saved)).toEqual({ count: 1, atLimit: false });
    expect(galleryAvailability(definition({ multiplicity: { mode: 'single' } }), saved)).toEqual({
      count: 1,
      atLimit: true,
    });
    expect(
      galleryAvailability(
        definition({ multiplicity: { mode: 'multiple', maxInstances: 2 } }),
        saved,
      ).atLimit,
    ).toBe(false);
    expect(
      galleryAvailability(
        definition({ multiplicity: { mode: 'multiple', maxInstances: 2 } }),
        state(['sample', 'sample']),
      ).atLimit,
    ).toBe(true);
    expect(saved).toEqual(before);
  });
  it('creates detached examples without loading or reusing saved content', () => {
    const original = { label: 'Sample' };
    const widget = definition({
      config: {
        version: 1,
        createDefault: () => original,
        parse: (value) => value as typeof original,
      },
    });
    const first = createGalleryPreview(widget, gallerySize(widget))!;
    const second = createGalleryPreview(widget, gallerySize(widget))!;
    expect(first).toMatchObject({
      instanceId: 'preview-sample',
      sizeId: 'large',
      revision: 0,
      config: original,
    });
    expect(first.config).not.toBe(original);
    expect(first.config).not.toBe(second.config);
    expect(widget.load).not.toHaveBeenCalled();
  });
  it('rejects undeclared shapes and unavailable examples without loading widget code', () => {
    const widget = definition();
    expect(createGalleryPreview(widget, { id: 'large', columns: 1, rows: 1 })).toBeNull();
    expect(createGalleryPreview(widget, { id: 'missing', columns: 1, rows: 1 })).toBeNull();
    expect(
      createGalleryPreview(
        definition({
          config: {
            ...widget.config,
            parse() {
              throw new Error('unavailable');
            },
          },
        }),
        gallerySize(widget),
      ),
    ).toBeNull();
    expect(widget.load).not.toHaveBeenCalled();
  });
});

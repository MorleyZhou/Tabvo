import { describe, expect, it } from 'vitest';
import { ComponentRegistry } from '../src/widget-system/registry';
import focusModule, { focusDefinition } from '../src/widgets/focus';
import { createFocusConfig, parseFocusConfig, resetFocusConfig } from '../src/widgets/focus/config';

describe('focus timer configuration', () => {
  it('creates independent stopped 25-minute timers without adding a default home placement', () => {
    const first = createFocusConfig();
    first.label = 'Writing';
    first.remainingMs = 1;
    expect(createFocusConfig()).toEqual({
      durationMinutes: 25,
      label: '',
      status: 'idle',
      endsAt: null,
      remainingMs: 1_500_000,
    });
    const registry = new ComponentRegistry();
    registry.register(focusModule);
    expect(registry.getDefaultWorkbench().instances).toEqual([]);
    expect(focusDefinition.multiplicity.mode).toBe('multiple');
    expect(focusDefinition.sizes.map(({ id }) => id)).toEqual(['compact', '1x1', '2x1']);
    expect(focusDefinition.defaultSizeId).toBe('2x1');
    expect(focusDefinition.sidebar.mode).toBe('none');
  });
  it('keeps the same running deadline and source identity in every declared size', () => {
    const registry = new ComponentRegistry();
    registry.register(focusModule);
    const config = {
      ...createFocusConfig(),
      label: 'Writing',
      status: 'running' as const,
      endsAt: 2_000_000,
    };
    for (const size of focusDefinition.sizes) {
      const state = registry.validateWorkbench({
        revision: 0,
        instances: [
          {
            instanceId: 'focus-source',
            componentType: 'focus',
            sizeId: size.id,
            configVersion: 1,
            revision: 7,
            config,
          },
        ],
        layout: [
          { instanceId: 'focus-source', x: 0, y: 0, width: size.columns, height: size.rows },
        ],
      });
      expect(state.instances[0]).toMatchObject({ instanceId: 'focus-source', config, revision: 7 });
    }
  });

  it('canonicalizes labels and resets settings to a new idle duration', () => {
    expect(resetFocusConfig(180, '  Long session  ')).toEqual({
      durationMinutes: 180,
      label: 'Long session',
      status: 'idle',
      endsAt: null,
      remainingMs: 10_800_000,
    });
    const paused = { ...createFocusConfig(), status: 'paused', remainingMs: 123_456 };
    expect(parseFocusConfig(paused)).toEqual(paused);
    expect(
      parseFocusConfig(JSON.parse(JSON.stringify({ ...paused, status: 'running', endsAt: 1 }))),
    ).toMatchObject({ status: 'running', endsAt: 1 });
  });

  it.each([0, -1, 181, 2.5, Number.NaN, Infinity, '25'])(
    'rejects an invalid duration %j',
    (durationMinutes) => {
      expect(() => parseFocusConfig({ ...createFocusConfig(), durationMinutes })).toThrow();
    },
  );

  it.each([
    { status: 'complete' },
    { status: 'running', endsAt: null },
    { status: 'running', endsAt: Number.MAX_SAFE_INTEGER + 1 },
    { status: 'paused', endsAt: 42 },
    { remainingMs: 1 },
    { status: 'paused', remainingMs: 0 },
    { status: 'paused', remainingMs: 1_500_001 },
    { status: 'paused', remainingMs: 2.5 },
    { label: 'x'.repeat(81) },
    { endpoint: 'https://example.com/' },
  ])('rejects an incoherent persisted timer %j', (patch) => {
    expect(() => parseFocusConfig({ ...createFocusConfig(), ...patch })).toThrow();
  });
});

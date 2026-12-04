import { beforeEach, describe, expect, it, vi } from 'vitest';
const native = vi.hoisted(() => ({
  panel: vi.fn(async (_view: string, _params: unknown) => {}),
  publish: vi.fn(async (_view: string, _params: unknown) => {}),
  workspace: vi.fn(async (_route: unknown) => {}),
  navigate: vi.fn((_route: unknown) => {}),
}));
vi.mock('wxt/browser', () => ({ browser: {} }));
vi.mock('../src/platform/browser', () => ({
  openSidebarView: native.panel,
  publishSidebarView: native.publish,
  updateBrowserContextWindow: vi.fn(),
}));
vi.mock('../src/platform/workspace', async (original) => ({
  ...(await original<typeof import('../src/platform/workspace')>()),
  openWorkspace: native.workspace,
}));
vi.mock('../src/workspace/navigation', () => ({ navigateWorkspace: native.navigate }));
import type { WidgetInstance, WorkbenchState } from '../src/widget-system/contract';
import { ComponentRegistry } from '../src/widget-system/registry';
import { createWidgetSidebarRequest } from '../src/widget-system/sidebar';
import calculatorModule from '../src/widgets/calculator';
import { createCalculatorConfig } from '../src/widgets/calculator/config';
import {
  calculatorHistoryScope,
  calculatorRoute,
  calculatorSourceToken,
  cancelCalculatorNavigation,
  openCalculatorFromWidget,
  openCalculatorWorkspace,
  readCalculatorHistoryId,
  resolveCalculatorPanelSource,
  returnFromCalculator,
} from '../src/widgets/calculator/navigation';
import { buildWorkspaceHash } from '../src/platform/workspace';
import { workspaceSidebarParams } from '../src/platform/workspace-link';
beforeEach(() => {
  vi.clearAllMocks();
  cancelCalculatorNavigation();
  native.publish.mockResolvedValue(undefined);
});

const instance: WidgetInstance = {
  instanceId: 'calculator-one',
  componentType: 'calculator',
  configVersion: 1,
  revision: 0,
  sizeId: 'compact',
  config: createCalculatorConfig(),
};
const params = { widget: { version: 1, sourceInstanceId: instance.instanceId } };
describe('calculator sidebar navigation', () => {
  it('uses the standard source-only sidebar contract without a data projection', () => {
    const registry = new ComponentRegistry();
    registry.register(calculatorModule);
    const state: WorkbenchState = {
      revision: 0,
      instances: [instance],
      layout: [{ instanceId: instance.instanceId, x: 0, y: 0, width: 1, height: 1 }],
    };
    const request = createWidgetSidebarRequest(registry, state, instance.instanceId);
    expect(request).toEqual({ viewId: 'calculator', params });
    expect(Object.keys(request.params.widget).sort()).toEqual(['sourceInstanceId', 'version']);
    expect(
      resolveCalculatorPanelSource(JSON.parse(JSON.stringify(request.params)), state.instances)
        .status,
    ).toBe('bound');
    registry.unregister('calculator');
    expect(() => createWidgetSidebarRequest(registry, state, instance.instanceId)).toThrow();
  });

  it('accepts direct navigation and both declared calculator sizes', () => {
    expect(resolveCalculatorPanelSource({}, undefined).status).toBe('global');
    for (const sizeId of ['compact', 'expanded']) {
      const source = resolveCalculatorPanelSource(params, [{ ...instance, sizeId }]);
      expect(source.status).toBe('bound');
      if (source.status === 'bound')
        expect(source.instance.config).toEqual(createCalculatorConfig());
    }
  });

  it('rejects malformed, missing, or changed sources instead of widening to the global panel', () => {
    for (const instances of [
      undefined,
      [],
      [{ ...instance, componentType: 'notes' }],
      [{ ...instance, sizeId: 'unknown' }],
      ...['app', '1x1', '2x1', '2x2'].map((sizeId) => [{ ...instance, sizeId }]),
      [{ ...instance, configVersion: 2 }],
      [{ ...instance, config: { expression: 'private' } }],
    ])
      expect(resolveCalculatorPanelSource(params, instances).status).toBe('invalid');
    for (const params of [
      { widget: { version: 1, sourceInstanceId: instance.instanceId, expression: 'private' } },
      { widget: { version: 2, sourceInstanceId: instance.instanceId } },
      { widget: { version: 1, sourceInstanceId: 'invalid source' } },
      { widget: { sourceInstanceId: instance.instanceId } },
      { widget: null },
      { widget: [] },
      { widget: { version: 1, sourceInstanceId: instance.instanceId }, input: 'private' },
      { calculator: { version: 1, sourceInstanceId: instance.instanceId } },
    ])
      expect(resolveCalculatorPanelSource(params, [instance]).status).toBe('invalid');
  });
});

describe('calculator widget and historical recall routing', () => {
  it('opens the native history panel inside the widget gesture and navigates to a full document synchronously', async () => {
    const opening = openCalculatorFromWidget(instance.instanceId);
    expect(native.panel).toHaveBeenCalledOnce();
    expect(native.navigate).toHaveBeenCalledOnce();
    expect(native.panel.mock.invocationCallOrder[0]!).toBeLessThan(
      native.navigate.mock.invocationCallOrder[0]!,
    );
    const route = native.navigate.mock.calls[0]![0] as ReturnType<typeof calculatorRoute>;
    expect(route).toMatchObject({
      kind: 'new-component',
      componentType: 'calculator',
      sidebarLink: {
        sourceInstanceId: instance.instanceId,
        token: calculatorSourceToken(instance.instanceId),
      },
    });
    expect(
      calculatorHistoryScope(native.panel.mock.calls[0]![1] as Record<string, unknown>, 'unused'),
    ).toEqual(route.sidebarLink);
    await opening;
  });
  it('retains a source session token and routes only record IDs with a fresh recall nonce', () => {
    const scope = {
      token: calculatorSourceToken(instance.instanceId),
      sourceInstanceId: instance.instanceId,
    };
    const first = calculatorRoute(scope, 'record-one'),
      second = calculatorRoute(scope, 'record-one');
    expect(first.kind).toBe('component');
    expect(second.kind).toBe('component');
    if (first.kind !== 'component' || second.kind !== 'component')
      throw new Error('Expected historical route');
    expect(first.itemId).not.toBe(second.itemId);
    expect(readCalculatorHistoryId(first.itemId)).toBe('record-one');
    expect(buildWorkspaceHash(first).length).toBeLessThan(300);
    const wire = JSON.stringify(workspaceSidebarParams(first, 'attach'));
    expect(wire).not.toContain('expression');
    expect(wire).not.toContain('result');
    expect(calculatorSourceToken('a'.repeat(128))).toMatch(/^[A-Za-z0-9_-]{1,100}$/);
    expect(calculatorSourceToken('a'.repeat(127) + 'b')).not.toBe(
      calculatorSourceToken('a'.repeat(128)),
    );
  });
  it('rejects mismatched source/command tokens and another component’s history command', () => {
    const scope = { token: 'session', sourceInstanceId: instance.instanceId };
    const params = workspaceSidebarParams(calculatorRoute(scope), 'attach');
    expect(calculatorHistoryScope(params, 'fallback')).toEqual(scope);
    expect(
      calculatorHistoryScope(
        { ...params, widget: { version: 1, sourceInstanceId: 'another-source' } },
        'fallback',
      ),
    ).toBeNull();
    expect(
      calculatorHistoryScope(
        { workspaceLink: { version: 1, mode: 'attach', token: 'session', componentType: 'notes' } },
        'fallback',
      ),
    ).toBeNull();
  });
  it('does not let a delayed sidebar publish reopen an older record after a newer selection or local return', async () => {
    let finish!: () => void;
    native.publish.mockReturnValueOnce(
      new Promise<void>((resolve) => {
        finish = resolve;
      }),
    );
    const old = openCalculatorWorkspace({ token: 'session' }, 'record-one');
    await openCalculatorWorkspace({ token: 'session' }, 'record-two');
    finish();
    await old;
    expect(native.workspace).toHaveBeenCalledOnce();
    const route = native.workspace.mock.calls[0]![0] as ReturnType<typeof calculatorRoute>;
    expect(route.kind === 'component' && readCalculatorHistoryId(route.itemId)).toBe('record-two');
    native.workspace.mockClear();
    native.publish.mockReturnValueOnce(
      new Promise<void>((resolve) => {
        finish = resolve;
      }),
    );
    const pending = openCalculatorWorkspace({ token: 'session' });
    returnFromCalculator();
    finish();
    await pending;
    expect(native.workspace).not.toHaveBeenCalled();
    expect(native.navigate).toHaveBeenLastCalledWith({ kind: 'home' });
  });
});

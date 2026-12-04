import { beforeEach, describe, expect, it, vi } from 'vitest';
const native = vi.hoisted(() => ({
  values: {} as Record<string, unknown>,
  listeners: new Set<(changes: Record<string, unknown>, area: string) => void>(),
  local: vi.fn(),
  available: true,
}));
vi.mock('wxt/browser', () => ({
  browser: {
    storage: {
      get session() {
        return native.available
          ? {
              get: async () => structuredClone(native.values),
              set: async (items: Record<string, unknown>) => {
                Object.assign(native.values, structuredClone(items));
              },
              remove: async (keys: string[]) => {
                for (const key of keys) delete native.values[key];
              },
            }
          : undefined;
      },
      get local() {
        native.local();
        return {};
      },
      onChanged: {
        addListener: (listener: (changes: Record<string, unknown>, area: string) => void) =>
          native.listeners.add(listener),
        removeListener: (listener: (changes: Record<string, unknown>, area: string) => void) =>
          native.listeners.delete(listener),
      },
    },
  },
}));
import {
  calculatorHistory,
  subscribeCalculatorHistory,
} from '../src/widgets/calculator/history-client';
import { CALCULATOR_HISTORY_PREFIX } from '../src/widgets/calculator/history';
beforeEach(() => {
  native.values = {};
  native.listeners.clear();
  native.local.mockClear();
  native.available = true;
});
describe('calculator native session adapter', () => {
  it('uses only session storage and listens only to its own session namespace', async () => {
    const scope = { token: 'scope' };
    await calculatorHistory.append(scope, { kind: 'calculation', expression: '1+2', result: '3' });
    expect(await calculatorHistory.read(scope)).toHaveLength(1);
    const change = vi.fn(),
      stop = subscribeCalculatorHistory(change);
    for (const listener of native.listeners) {
      listener({ unrelated: {} }, 'session');
      listener({ [CALCULATOR_HISTORY_PREFIX + 'record']: {} }, 'local');
      listener({ [CALCULATOR_HISTORY_PREFIX + 'record']: {} }, 'session');
    }
    expect(change).toHaveBeenCalledOnce();
    stop();
    expect(native.listeners.size).toBe(0);
    expect(native.local).not.toHaveBeenCalled();
  });
  it('reports unavailable session storage without falling back to durable local storage', async () => {
    native.available = false;
    await expect(calculatorHistory.read({ token: 'scope' })).rejects.toThrow(
      'Session history is unavailable',
    );
    expect(native.local).not.toHaveBeenCalled();
  });
});

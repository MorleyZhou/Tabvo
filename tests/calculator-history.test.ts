import { describe, expect, it } from 'vitest';
import { createCalculatorConfig } from '../src/widgets/calculator/config';
import {
  CALCULATOR_HISTORY_PREFIX,
  createCalculatorHistoryStore,
  parseHistoryContent,
  readCalculatorRecall,
  type CalculatorHistoryContent,
  type CalculatorSessionStorage,
} from '../src/widgets/calculator/history';

class SessionArea implements CalculatorSessionStorage {
  values: Record<string, unknown> = {};
  async get(keys: null | string | string[]) {
    const wanted =
      keys === null ? Object.keys(this.values) : typeof keys === 'string' ? [keys] : keys;
    return structuredClone(
      Object.fromEntries(
        wanted.filter((key) => key in this.values).map((key) => [key, this.values[key]]),
      ),
    );
  }
  async set(items: Record<string, unknown>) {
    Object.assign(this.values, structuredClone(items));
  }
  async remove(keys: string[]) {
    for (const key of keys) delete this.values[key];
  }
}
const content: CalculatorHistoryContent = {
  kind: 'calculation',
  expression: '2*(3+4)',
  result: '14',
};
const source = { token: 'session-one', sourceInstanceId: 'calculator-one' };
function fixture() {
  const area = new SessionArea();
  let serial = 0;
  const store = createCalculatorHistoryStore(
    area,
    () => 1000,
    () => `record-${++serial}`,
  );
  return { area, store };
}
describe('bounded calculator browser-session history', () => {
  it('reads the same source after reopening the service, without widening to another source, token, or global scope', async () => {
    const { area, store } = fixture();
    const entry = await store.append(source, content);
    const reopened = createCalculatorHistoryStore(area);
    expect((await reopened.get(source, entry.id))?.content).toEqual(content);
    for (const scope of [
      { ...source, token: 'session-two' },
      { ...source, sourceInstanceId: 'calculator-two' },
      { token: source.token },
    ])
      expect(await reopened.get(scope, entry.id)).toBeUndefined();
    expect(await createCalculatorHistoryStore(new SessionArea()).read(source)).toEqual([]);
    expect(Object.keys(area.values).every((key) => key.startsWith(CALCULATOR_HISTORY_PREFIX))).toBe(
      true,
    );
  });

  it('keeps the most recent 30 records per scope, with a global ceiling of 100', async () => {
    const { area, store } = fixture();
    const first = await store.append(source, content);
    for (let index = 0; index < 35; index++) await store.append(source, content);
    expect(await store.read(source)).toHaveLength(30);
    expect(await store.get(source, first.id)).toBeUndefined();
    for (let group = 0; group < 4; group++)
      for (let index = 0; index < 30; index++)
        await store.append({ ...source, sourceInstanceId: `source-${group}` }, content);
    expect(Object.keys(area.values)).toHaveLength(100);
    expect(await store.read({ ...source, sourceInstanceId: 'source-3' })).toHaveLength(30);
  });

  it('does not overwrite another page’s accepted records and only clears the selected source/token', async () => {
    const { area, store } = fixture();
    const other = createCalculatorHistoryStore(
      area,
      () => 2000,
      () => 'other-record',
    );
    area.values.unrelated = { setting: true };
    const secondScope = { ...source, sourceInstanceId: 'calculator-two' };
    await Promise.all([store.append(source, content), other.append(secondScope, content)]);
    expect(await store.read(source)).toHaveLength(1);
    expect(await other.read(secondScope)).toHaveLength(1);
    await store.clear(source);
    expect(await store.read(source)).toEqual([]);
    expect(await other.read(secondScope)).toHaveLength(1);
    expect(area.values.unrelated).toEqual({ setting: true });
  });

  it('retains valid conversion input and preferences without accepting forged output or executable text', async () => {
    const { store } = fixture();
    const conversion: CalculatorHistoryContent = {
      kind: 'conversion',
      config: {
        ...createCalculatorConfig(),
        mode: 'converter',
        category: 'temperature',
        fromUnit: 'c',
        toUnit: 'f',
      },
      input: '212',
      side: 'to',
    };
    const entry = await store.append(source, conversion);
    expect((await store.get(source, entry.id))?.content).toEqual(conversion);
    for (const invalid of [
      { ...content, result: '999' },
      { ...content, expression: 'globalThis.secret=1' },
      { ...content, expression: '1'.repeat(513) },
      { ...conversion, input: '1/0' },
      { ...conversion, config: { ...conversion.config, fromUnit: 'kg' } },
      { ...content, body: 'private text' },
    ])
      expect(() => parseHistoryContent(invalid)).toThrow();
  });

  it('ignores malformed session records and reports a failed session write without damaging accepted history', async () => {
    const { area, store } = fixture();
    await store.append(source, content);
    const key = Object.keys(area.values)[0]!;
    area.values[`${CALCULATOR_HISTORY_PREFIX}forged`] = {
      ...(area.values[key] as object),
      content: { ...content, result: '<script>' },
    };
    expect(await store.read(source)).toHaveLength(1);
    const failed = createCalculatorHistoryStore({
      ...area,
      get: area.get.bind(area),
      set: async () => {
        throw new Error('session quota');
      },
      remove: area.remove.bind(area),
    });
    await expect(failed.append(source, content)).rejects.toThrow('session quota');
    expect(await store.read(source)).toHaveLength(1);
  });

  it('discards a late recall after an edit, route switch, source invalidation, or disposal', async () => {
    const { store } = fixture();
    const entry = await store.append(source, content);
    for (const reason of ['edit', 'route', 'source', 'dispose']) {
      let resolve!: (value: typeof entry) => void;
      const result = new Promise<typeof entry>((accept) => {
        resolve = accept;
      });
      let current = true;
      const recalled = readCalculatorRecall({ get: () => result }, source, entry.id, () => current);
      current = false;
      resolve(entry);
      expect(await recalled, reason).toBeUndefined();
    }
    expect(await readCalculatorRecall(store, source, entry.id, () => true)).toEqual(entry);
  });
});

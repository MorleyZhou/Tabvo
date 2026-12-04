import { parseCalculatorConfig, type CalculatorConfig } from './config';
import { evaluateExpression, formatCalculatorResult, MAX_EXPRESSION_LENGTH } from './math';
import { conversionFields } from './session';

export const CALCULATOR_HISTORY_PREFIX = 'tabvo.calculator.session-history.v1:';
export const CALCULATOR_HISTORY_LIMIT = 30;
export const CALCULATOR_HISTORY_TOTAL_LIMIT = 100;
const tokenPattern = /^[A-Za-z0-9_-]{1,100}$/;
const sourcePattern = /^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/;
export interface CalculatorHistoryScope {
  token: string;
  sourceInstanceId?: string;
}
export type CalculatorHistoryContent =
  | { kind: 'calculation'; expression: string; result: string }
  | { kind: 'conversion'; config: CalculatorConfig; input: string; side: 'from' | 'to' };
export interface CalculatorHistoryEntry {
  version: 1;
  id: string;
  scope: CalculatorHistoryScope;
  createdAt: number;
  content: CalculatorHistoryContent;
}
export interface CalculatorSessionStorage {
  get(keys: null | string | string[]): Promise<Record<string, unknown>>;
  set(items: Record<string, unknown>): Promise<void>;
  remove(keys: string[]): Promise<void>;
}
const exact = (value: Record<string, unknown>, keys: string[]) =>
  Object.keys(value).length === keys.length && keys.every((key) => Object.hasOwn(value, key));
export function parseHistoryScope(value: unknown): CalculatorHistoryScope {
  if (!value || typeof value !== 'object' || Array.isArray(value))
    throw new Error('Invalid calculator history scope.');
  const raw = value as Record<string, unknown>;
  if (
    !exact(raw, raw.sourceInstanceId === undefined ? ['token'] : ['token', 'sourceInstanceId']) ||
    typeof raw.token !== 'string' ||
    !tokenPattern.test(raw.token) ||
    (raw.sourceInstanceId !== undefined &&
      (typeof raw.sourceInstanceId !== 'string' || !sourcePattern.test(raw.sourceInstanceId)))
  )
    throw new Error('Invalid calculator history scope.');
  return {
    token: raw.token,
    ...(raw.sourceInstanceId !== undefined
      ? { sourceInstanceId: raw.sourceInstanceId as string }
      : {}),
  };
}
export const historyScopeKey = (scope: CalculatorHistoryScope) => {
  const value = parseHistoryScope(scope);
  return `${value.sourceInstanceId === undefined ? 'global' : 'source-' + value.sourceInstanceId}:${value.token}:`;
};
export function parseHistoryContent(value: unknown): CalculatorHistoryContent {
  if (!value || typeof value !== 'object' || Array.isArray(value))
    throw new Error('Invalid calculator history content.');
  const raw = value as Record<string, unknown>;
  if (
    raw.kind === 'calculation' &&
    exact(raw, ['kind', 'expression', 'result']) &&
    typeof raw.expression === 'string' &&
    raw.expression.length <= MAX_EXPRESSION_LENGTH &&
    typeof raw.result === 'string' &&
    raw.result.length <= 64
  ) {
    const result = formatCalculatorResult(evaluateExpression(raw.expression));
    if (raw.result === result) return { kind: 'calculation', expression: raw.expression, result };
  }
  if (
    raw.kind === 'conversion' &&
    exact(raw, ['kind', 'config', 'input', 'side']) &&
    typeof raw.input === 'string' &&
    raw.input.trim() &&
    raw.input.length <= 128 &&
    (raw.side === 'from' || raw.side === 'to')
  ) {
    const config = parseCalculatorConfig(raw.config);
    if (
      config.mode === 'converter' &&
      !conversionFields({ input: raw.input, side: raw.side }, config).error
    )
      return { kind: 'conversion', config, input: raw.input, side: raw.side };
  }
  throw new Error('Invalid calculator history content.');
}
export function parseHistoryEntry(value: unknown): CalculatorHistoryEntry {
  if (!value || typeof value !== 'object' || Array.isArray(value))
    throw new Error('Invalid calculator history entry.');
  const raw = value as Record<string, unknown>;
  if (
    !exact(raw, ['version', 'id', 'scope', 'createdAt', 'content']) ||
    raw.version !== 1 ||
    typeof raw.id !== 'string' ||
    !tokenPattern.test(raw.id) ||
    !Number.isSafeInteger(raw.createdAt) ||
    (raw.createdAt as number) < 0
  )
    throw new Error('Invalid calculator history entry.');
  return {
    version: 1,
    id: raw.id,
    scope: parseHistoryScope(raw.scope),
    createdAt: raw.createdAt as number,
    content: parseHistoryContent(raw.content),
  };
}
function entries(items: Record<string, unknown>) {
  const values: { key: string; entry: CalculatorHistoryEntry }[] = [];
  for (const [key, value] of Object.entries(items)) {
    if (!key.startsWith(CALCULATOR_HISTORY_PREFIX)) continue;
    try {
      const entry = parseHistoryEntry(value);
      if (key === CALCULATOR_HISTORY_PREFIX + historyScopeKey(entry.scope) + entry.id)
        values.push({ key, entry });
    } catch {
      /* Invalid session values never enter the editor. */
    }
  }
  return values.sort(
    (a, b) => b.entry.createdAt - a.entry.createdAt || b.entry.id.localeCompare(a.entry.id),
  );
}

/** One key per record avoids overwriting other pages' accepted calculations. No durable store is used. */
export function createCalculatorHistoryStore(
  area: CalculatorSessionStorage,
  clock = Date.now,
  id: () => string = () => crypto.randomUUID(),
) {
  let lastCreated = 0;
  async function read(scope: CalculatorHistoryScope): Promise<CalculatorHistoryEntry[]> {
    const key = historyScopeKey(scope);
    return entries(await area.get(null))
      .filter((value) => historyScopeKey(value.entry.scope) === key)
      .slice(0, CALCULATOR_HISTORY_LIMIT)
      .map((value) => value.entry);
  }
  async function get(
    scope: CalculatorHistoryScope,
    recordId: string,
  ): Promise<CalculatorHistoryEntry | undefined> {
    if (!tokenPattern.test(recordId)) return;
    return (await read(scope)).find((entry) => entry.id === recordId);
  }
  async function append(scope: CalculatorHistoryScope, content: CalculatorHistoryContent) {
    lastCreated = Math.max(clock(), lastCreated + 1);
    const entry = parseHistoryEntry({
      version: 1,
      id: id(),
      scope,
      createdAt: lastCreated,
      content,
    });
    const key = CALCULATOR_HISTORY_PREFIX + historyScopeKey(entry.scope) + entry.id;
    await area.set({ [key]: entry });
    const values = entries(await area.get(null));
    const counts = new Map<string, number>();
    let retained = 0;
    const removed: string[] = [];
    for (const value of values) {
      const group = historyScopeKey(value.entry.scope);
      const count = (counts.get(group) ?? 0) + 1;
      counts.set(group, count);
      if (count > CALCULATOR_HISTORY_LIMIT || retained >= CALCULATOR_HISTORY_TOTAL_LIMIT)
        removed.push(value.key);
      else retained++;
    }
    if (removed.length) await area.remove(removed);
    return entry;
  }
  async function clear(scope: CalculatorHistoryScope) {
    const prefix = CALCULATOR_HISTORY_PREFIX + historyScopeKey(scope);
    const keys = Object.keys(await area.get(null)).filter((key) => key.startsWith(prefix));
    if (keys.length) await area.remove(keys);
  }
  return { read, get, append, clear };
}

/** Check ownership after asynchronous session reads, including user edits during the read. */
export async function readCalculatorRecall(
  store: Pick<ReturnType<typeof createCalculatorHistoryStore>, 'get'>,
  scope: CalculatorHistoryScope,
  recordId: string,
  isCurrent: () => boolean,
): Promise<CalculatorHistoryEntry | undefined> {
  const entry = await store.get(scope, recordId);
  return isCurrent() ? entry : undefined;
}

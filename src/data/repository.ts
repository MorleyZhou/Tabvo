import {
  DATABASE_NAME,
  SCHEMA_VERSION,
  decryptRecord,
  encryptRecord,
  generateDeviceKey,
  type EncryptedRecord,
} from './crypto';
import type {
  NavigationItem,
  NewNavigation,
  Note,
  NoteHistory,
  Settings,
  Snapshot,
  Space,
  TodoList,
  TodoTask,
  NewTodoTask,
  TodoTaskPatch,
  Calendar,
  CalendarEvent,
  NewCalendarEvent,
  CalendarEventPatch,
} from './types';
import {
  CALENDAR_LIMITS,
  calendarTitle,
  parseCalendarEventInput,
  assertCalendarEventPatch,
} from './calendar';
import { cleanTodoTitle, parseTodoDueDate, parseTodoTaskInput, TODO_LIMITS } from './todos';
import type { WidgetInstance, WidgetPlacement, WorkbenchState } from '../widget-system/contract';
import { GRID_COLUMNS, GRID_ROWS, GRID_VERSION } from '../widget-system/grid';

export const LIMITS = Object.freeze({
  noteHistoryVersions: 20,
  noteVersionBytes: 768 * 1024,
  noteBytes: 4 * 1024 * 1024,
  allNotesBytes: 16 * 1024 * 1024,
});

export class DataError extends Error {
  constructor(
    message: string,
    public readonly code: string = 'INVALID_DATA',
  ) {
    super(message);
    this.name = 'DataError';
  }
}

export interface NoteSourceUpdate {
  readonly instanceId: string;
  /** Pure callback: CAS retries pass the newest config, never an opening-time copy. */
  readonly updateConfig: (current: unknown, noteId: string) => unknown;
}

const encoder = new TextEncoder();
const sizeOf = (value: unknown) => encoder.encode(JSON.stringify(value)).byteLength;
const makeId = () => crypto.randomUUID();
const clone = <T>(value: T): T => structuredClone(value);
const serializeWidgetConfig = (value: unknown): string =>
  JSON.stringify(value, (_key, child: unknown) =>
    child && typeof child === 'object' && !Array.isArray(child)
      ? Object.fromEntries(
          Object.entries(child).sort(([left], [right]) => left.localeCompare(right)),
        )
      : child,
  );
const cleanTitle = (value: string, fallback: string) => value.trim().slice(0, 500) || fallback;
interface RecordFingerprint {
  space: string;
  serialized: string;
}
interface EncryptedChanges {
  records: EncryptedRecord[];
  deleted: string[];
}

const EMPTY_SETTINGS: Settings = {
  currentSpaceId: '',
  defaultSpaceId: '',
  language: 'zh-CN',
};
const emptySnapshot = (): Snapshot => ({
  spaces: [],
  navigation: [],
  notes: [],
  noteHistory: [],
  todoLists: [],
  todoTasks: [],
  calendars: [],
  calendarEvents: [],
  settings: { ...EMPTY_SETTINGS },
});

function request<T>(value: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    value.onsuccess = () => resolve(value.result);
    value.onerror = () => reject(value.error ?? new DataError('无法读取本地数据库。', 'STORAGE'));
  });
}

function completed(transaction: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    transaction.oncomplete = () => resolve();
    transaction.onabort = () =>
      reject(transaction.error ?? new DataError('本地写入未完成，原数据已保留。', 'STORAGE'));
    transaction.onerror = () => {
      /* onabort handles the complete transaction failure. */
    };
  });
}

/** Only explicit http(s) URLs may become favorites; scripts and credential URLs are rejected. */
export function normalizeWebUrl(value: string): string {
  let url: URL;
  try {
    url = new URL(value.trim());
  } catch {
    throw new DataError('请输入完整的 http:// 或 https:// 网址。', 'URL');
  }
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) {
    throw new DataError('收藏只接受不含账号密码的 HTTP / HTTPS 网址。', 'URL');
  }
  return url.href;
}

function validateNoteSizes(snapshot: Snapshot): void {
  for (const note of snapshot.notes) {
    const history = snapshot.noteHistory.filter((item) => item.noteId === note.id);
    // Every edit is a complete bounded version. Reject instead of truncating text or silently dropping versions for size.
    if (
      sizeOf({ title: note.title, body: note.body }) > LIMITS.noteVersionBytes ||
      history.some(
        (item) => sizeOf({ title: item.title, body: item.body }) > LIMITS.noteVersionBytes,
      )
    ) {
      throw new DataError('每个便笺版本最多 768 KiB，请缩短正文后保存。', 'NOTE_VERSION_LIMIT');
    }
    if (sizeOf(note) + sizeOf(history) > LIMITS.noteBytes) {
      throw new DataError('这篇便笺及历史已达到 4 MiB，无法保存本次修改。', 'NOTE_LIMIT');
    }
    if (history.length > LIMITS.noteHistoryVersions)
      throw new DataError('便笺历史版本过多。', 'NOTE_HISTORY_LIMIT');
  }
  if (sizeOf(snapshot.notes) + sizeOf(snapshot.noteHistory) > LIMITS.allNotesBytes) {
    throw new DataError('便笺及历史总量已达到 16 MiB，无法保存本次修改。', 'NOTES_LIMIT');
  }
}

function requireSpace(snapshot: Snapshot, id: string): Space {
  const space = snapshot.spaces.find((item) => item.id === id);
  if (!space) throw new DataError('这个 Space 已不存在。', 'NOT_FOUND');
  return space;
}

function validateFolder(snapshot: Snapshot, spaceId: string, folderId: string | null): void {
  if (!folderId) return;
  const folder = snapshot.navigation.find((item) => item.id === folderId);
  if (!folder || folder.type !== 'folder' || folder.spaceId !== spaceId) {
    throw new DataError('网址只能放入同一 Space 的文件夹。', 'FOLDER');
  }
}

function requireNavigationSite(snapshot: Snapshot, id: string): NavigationItem {
  const item = snapshot.navigation.find((value) => value.id === id);
  if (!item) throw new DataError('这个收藏已不存在。', 'NOT_FOUND');
  if (item.type !== 'site') throw new DataError('只能拖动收藏网页。', 'NAVIGATION_TYPE');
  return item;
}

function navigationSiblings(snapshot: Snapshot, spaceId: string, folderId: string | null) {
  return snapshot.navigation
    .filter((item) => item.spaceId === spaceId && item.folderId === folderId)
    .sort((a, b) => a.order - b.order || a.id.localeCompare(b.id));
}

function orderNavigation(items: NavigationItem[]): void {
  items.forEach((item, index) => {
    item.order = index;
  });
}

/** Called only within mutate, after resolving the source from its latest snapshot. */
function placeNavigationSite(
  snapshot: Snapshot,
  site: NavigationItem,
  folderId: string | null,
  beforeId?: string | null,
): void {
  if (folderId !== null && (typeof folderId !== 'string' || !folderId))
    throw new DataError('请选择有效的目标文件夹。', 'FOLDER');
  validateFolder(snapshot, site.spaceId, folderId);
  const destination = navigationSiblings(snapshot, site.spaceId, folderId);
  if (beforeId != null && !destination.some((item) => item.id === beforeId))
    throw new DataError('目标位置已不存在或不属于此文件夹。', 'NAVIGATION_TARGET');
  if (beforeId === site.id) return;
  const previousFolderId = site.folderId;
  const previous = navigationSiblings(snapshot, site.spaceId, previousFolderId).filter(
    (item) => item.id !== site.id,
  );
  const next = destination.filter((item) => item.id !== site.id);
  const index = beforeId == null ? next.length : next.findIndex((item) => item.id === beforeId);
  next.splice(index, 0, site);
  site.folderId = folderId;
  if (previousFolderId !== folderId) orderNavigation(previous);
  orderNavigation(next);
}

function newNavigationFolderTitle(snapshot: Snapshot, spaceId: string, title?: string): string {
  const base = cleanTitle(title ?? '', '新建文件夹');
  const titles = new Set(
    snapshot.navigation
      .filter((item) => item.spaceId === spaceId && item.type === 'folder')
      .map((item) => item.title),
  );
  let candidate = base;
  for (let index = 2; titles.has(candidate); index += 1) {
    const suffix = ` ${index}`;
    candidate = `${base.slice(0, 500 - suffix.length)}${suffix}`;
  }
  return candidate;
}

function spaceColor(value: string): string {
  if (!/^#[\da-f]{6}$/i.test(value)) throw new DataError('主题色必须是六位十六进制颜色。', 'COLOR');
  return value;
}

function validateWorkbenchState(
  value: unknown,
  columns = GRID_COLUMNS,
  rows = GRID_ROWS,
): WorkbenchState {
  const invalid = () =>
    new DataError(
      `工作台无效。实例与布局必须一一对应，使用整数网格、位于 ${columns} × ${rows} 范围内且互不重叠。`,
      'WORKBENCH_LAYOUT',
    );
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw invalid();
  const rawState = value as Record<string, unknown>;
  if (!Number.isSafeInteger(rawState.revision) || (rawState.revision as number) < 0)
    throw invalid();
  if (!Array.isArray(rawState.instances) || !Array.isArray(rawState.layout)) throw invalid();
  if (
    (rawState.gridVersion !== undefined && rawState.gridVersion !== GRID_VERSION) ||
    rawState.instances.length > GRID_COLUMNS * GRID_ROWS ||
    rawState.instances.length !== rawState.layout.length
  )
    throw invalid();
  const identifier = (id: unknown): id is string =>
    typeof id === 'string' && /^[a-zA-Z0-9][a-zA-Z0-9._-]{0,127}$/.test(id);
  const instances: WidgetInstance[] = [];
  const seen = new Set<string>();
  for (const raw of rawState.instances) {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw invalid();
    const { instanceId, componentType, sizeId, configVersion, revision, config } = raw as Record<
      string,
      unknown
    >;
    if (
      !identifier(instanceId) ||
      seen.has(instanceId) ||
      !identifier(componentType) ||
      !identifier(sizeId) ||
      !Number.isSafeInteger(configVersion) ||
      (configVersion as number) < 1 ||
      !Number.isSafeInteger(revision) ||
      (revision as number) < 0
    )
      throw invalid();
    validateWidgetJson(config);
    seen.add(instanceId);
    instances.push({
      instanceId,
      componentType,
      sizeId,
      configVersion: configVersion as number,
      revision: revision as number,
      config: clone(config),
    } as WidgetInstance);
  }
  const layout: WidgetPlacement[] = [];
  const placed = new Set<string>();
  for (const raw of rawState.layout) {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw invalid();
    const { instanceId, x, y, width, height } = raw as Record<string, unknown>;
    if (
      !identifier(instanceId) ||
      !seen.has(instanceId) ||
      placed.has(instanceId) ||
      typeof x !== 'number' ||
      typeof y !== 'number' ||
      typeof width !== 'number' ||
      typeof height !== 'number' ||
      ![x, y, width, height].every(Number.isInteger) ||
      x < 0 ||
      y < 0 ||
      width < 1 ||
      height < 1 ||
      x + width > columns ||
      y + height > rows
    )
      throw invalid();
    if (
      layout.some(
        (item) =>
          x < item.x + item.width &&
          x + width > item.x &&
          y < item.y + item.height &&
          y + height > item.y,
      )
    )
      throw invalid();
    placed.add(instanceId);
    // Select only the canonical fields so callers cannot persist arbitrary data.
    layout.push({ instanceId, x, y, width, height });
  }
  return { gridVersion: GRID_VERSION, revision: rawState.revision as number, instances, layout };
}

/** Subdivide a stored legacy grid once, preserving every widget's visible position and size. */
function readStoredWorkbench(value: WorkbenchState): WorkbenchState {
  if (value.gridVersion === GRID_VERSION) return validateWorkbenchState(value);
  const legacy = validateWorkbenchState(value, 7, 5);
  return validateWorkbenchState({
    ...legacy,
    revision: legacy.revision + 1,
    layout: legacy.layout.map((item) => ({
      ...item,
      x: item.x * 2,
      y: item.y * 2,
      width: item.width * 2,
      height: item.height * 2,
    })),
  });
}

/** Reject values that JSON would silently drop or coerce before encrypted persistence. */
function validateWidgetJson(value: unknown): void {
  const ancestors = new Set<object>();
  const visit = (current: unknown, depth: number): void => {
    if (depth > 32) throw new DataError('组件配置嵌套过深。', 'WIDGET_CONFIG');
    if (current === null || typeof current === 'string' || typeof current === 'boolean') return;
    if (typeof current === 'number' && Number.isFinite(current)) return;
    if (!current || typeof current !== 'object' || ancestors.has(current))
      throw new DataError('组件配置必须是有效的 JSON 数据。', 'WIDGET_CONFIG');
    const prototype = Object.getPrototypeOf(current);
    if (!Array.isArray(current) && prototype !== Object.prototype && prototype !== null)
      throw new DataError('组件配置必须是有效的 JSON 数据。', 'WIDGET_CONFIG');
    if (Reflect.ownKeys(current).some((key) => typeof key !== 'string'))
      throw new DataError('组件配置必须是有效的 JSON 数据。', 'WIDGET_CONFIG');
    ancestors.add(current);
    if (Array.isArray(current)) {
      if (
        Object.keys(current).some(
          (key) => !/^(0|[1-9]\d*)$/.test(key) || Number(key) >= current.length,
        )
      )
        throw new DataError('组件配置数组不支持附加属性。', 'WIDGET_CONFIG');
      for (let index = 0; index < current.length; index += 1) {
        if (!Object.hasOwn(current, index))
          throw new DataError('组件配置不支持稀疏数组。', 'WIDGET_CONFIG');
        visit(current[index], depth + 1);
      }
    } else {
      for (const child of Object.values(current)) visit(child, depth + 1);
    }
    ancestors.delete(current);
  };
  visit(value, 0);
  if (sizeOf(value) > 64 * 1024) throw new DataError('每个组件配置最多 64 KiB。', 'WIDGET_CONFIG');
}

export interface RepositoryOptions {
  databaseName?: string;
  broadcast?: boolean;
  defaultWorkbench?: () => WorkbenchState;
  /** Pure catalog validation; unavailable component types must remain preserved. */
  validateWorkbench?: (state: WorkbenchState) => WorkbenchState;
  /** Reconcile retired display sizes when reading a stored catalog; never alters write input. */
  reconcileWorkbenchSizes?: (state: WorkbenchState) => WorkbenchState;
}

function uniqueSpaceName(snapshot: Snapshot, name?: string): string {
  if (name?.trim()) {
    const clean = name.trim().slice(0, 80);
    if (snapshot.spaces.some((item) => item.name === clean))
      throw new DataError('已有同名 Space，请换一个名称。', 'DUPLICATE_SPACE');
    return clean;
  }
  let index = 1;
  while (snapshot.spaces.some((item) => item.name === `Space ${index}`)) index += 1;
  return `Space ${index}`;
}

export class TabvoRepository {
  private database?: Promise<IDBDatabase>;
  private deviceKey?: Promise<CryptoKey>;
  private initialization?: Promise<void>;
  private listeners = new Set<() => void>();
  private channel?: BroadcastChannel;
  private readonly databaseName: string;
  private readonly broadcast: boolean;
  private readonly defaultWorkbench: () => WorkbenchState;
  private readonly catalogValidator?: RepositoryOptions['validateWorkbench'];
  private readonly reconcileWorkbenchSizes?: RepositoryOptions['reconcileWorkbenchSizes'];

  constructor(options: RepositoryOptions = {}) {
    this.databaseName = options.databaseName ?? DATABASE_NAME;
    this.broadcast = options.broadcast ?? true;
    this.defaultWorkbench =
      options.defaultWorkbench ?? (() => ({ revision: 0, instances: [], layout: [] }));
    this.catalogValidator = options.validateWorkbench;
    this.reconcileWorkbenchSizes = options.reconcileWorkbenchSizes;
  }

  private validateWorkbench(state: unknown): WorkbenchState {
    const canonical = validateWorkbenchState(state);
    return this.catalogValidator
      ? validateWorkbenchState(this.catalogValidator(canonical))
      : canonical;
  }

  private open(): Promise<IDBDatabase> {
    if (!this.database) {
      this.database = new Promise((resolve, reject) => {
        const opening = indexedDB.open(this.databaseName, SCHEMA_VERSION);
        opening.onupgradeneeded = () => {
          const db = opening.result;
          db.createObjectStore('records', { keyPath: 'key' });
          db.createObjectStore('keys');
          db.createObjectStore('meta');
        };
        opening.onsuccess = () => {
          const db = opening.result;
          db.onversionchange = () => {
            db.close();
            this.database = undefined;
            this.deviceKey = undefined;
            this.initialization = undefined;
          };
          resolve(db);
        };
        opening.onerror = () =>
          reject(opening.error ?? new DataError('无法打开加密数据库。', 'STORAGE'));
        opening.onblocked = () =>
          reject(new DataError('请关闭其他 Tabvo 页面后重试数据库升级。', 'BLOCKED'));
      });
      void this.database.catch(() => {
        this.database = undefined;
      });
    }
    return this.database;
  }

  private key(): Promise<CryptoKey> {
    if (!this.deviceKey) {
      this.deviceKey = (async () => {
        const db = await this.open();
        // Generate outside IDB transaction: awaiting Web Crypto would let an IDB transaction auto-close.
        const candidate = await generateDeviceKey();
        const transaction = db.transaction(['keys', 'records'], 'readwrite');
        const done = completed(transaction);
        const keys = transaction.objectStore('keys');
        const existing = (await request(keys.get('device-key'))) as CryptoKey | undefined;
        if (!existing && (await request(transaction.objectStore('records').count())) > 0) {
          await done;
          throw new DataError(
            '设备密钥缺失，已保留原有密文。此设备绑定密钥无法从其他设备恢复。',
            'KEY_MISSING',
          );
        }
        const key = existing ?? candidate;
        if (!existing) keys.put(key, 'device-key');
        await done;
        if (
          key.extractable ||
          key.algorithm.name !== 'AES-GCM' ||
          (key.algorithm as AesKeyAlgorithm).length !== 256
        ) {
          throw new DataError('设备密钥不符合 Tabvo 的加密要求。', 'KEY');
        }
        return key;
      })();
      void this.deviceKey.catch(() => {
        this.deviceKey = undefined;
      });
    }
    return this.deviceKey;
  }

  private connectChannel(): void {
    if (this.broadcast && !this.channel && typeof BroadcastChannel !== 'undefined') {
      this.channel = new BroadcastChannel(`${this.databaseName}:changes`);
      this.channel.onmessage = () => {
        for (const listener of this.listeners) {
          try {
            listener();
          } catch {
            /* Isolate consumers. */
          }
        }
      };
    }
  }

  subscribe(listener: () => void): () => void {
    this.connectChannel();
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private notify(): void {
    this.connectChannel();
    for (const listener of this.listeners) {
      // A consumer's rendering exception must not report an already committed write as failed.
      try {
        listener();
      } catch {
        /* Ignore faulty subscribers. */
      }
    }
    this.channel?.postMessage({ changed: true });
  }

  private async load(withFingerprints = false): Promise<{
    revision: number;
    snapshot: Snapshot;
    fingerprints: Map<string, RecordFingerprint>;
    workbenchUpgraded: boolean;
  }> {
    const [db, key] = await Promise.all([this.open(), this.key()]);
    const transaction = db.transaction(['records', 'meta'], 'readonly');
    const done = completed(transaction);
    const [records, revision] = await Promise.all([
      request(transaction.objectStore('records').getAll()) as Promise<EncryptedRecord[]>,
      request(transaction.objectStore('meta').get('revision')) as Promise<number | undefined>,
    ]);
    await done;
    const snapshot = emptySnapshot();
    let workbenchUpgraded = false;
    const fingerprints = new Map<string, RecordFingerprint>();
    const values = await Promise.all(
      records.map(async (record) => ({
        record,
        value: await decryptRecord(key, this.databaseName, record),
      })),
    );
    for (const { record, value } of values) {
      if (withFingerprints)
        fingerprints.set(record.key, { space: record.space, serialized: JSON.stringify(value) });
      switch (record.namespace) {
        case 'spaces':
          snapshot.spaces.push(value as Space);
          break;
        case 'navigation':
          snapshot.navigation.push(value as NavigationItem);
          break;
        case 'notes':
          snapshot.notes.push(value as Note);
          break;
        case 'note_history':
          snapshot.noteHistory.push(value as NoteHistory);
          break;
        case 'todo_lists':
          snapshot.todoLists.push(value as TodoList);
          break;
        case 'todo_tasks':
          snapshot.todoTasks.push(value as TodoTask);
          break;
        case 'calendars':
          snapshot.calendars.push(value as Calendar);
          break;
        case 'calendar_events':
          snapshot.calendarEvents.push(value as CalendarEvent);
          break;
        case 'settings': {
          const settings = value as Settings;
          workbenchUpgraded =
            settings.workbench !== undefined && settings.workbench.gridVersion === undefined;
          let workbench =
            settings.workbench === undefined ? undefined : readStoredWorkbench(settings.workbench);
          if (workbench && this.reconcileWorkbenchSizes) {
            const current = validateWorkbenchState(this.reconcileWorkbenchSizes(workbench));
            if (JSON.stringify(current) !== JSON.stringify(workbench)) workbenchUpgraded = true;
            workbench = current;
          }
          snapshot.settings = {
            currentSpaceId: settings.currentSpaceId ?? EMPTY_SETTINGS.currentSpaceId,
            defaultSpaceId: settings.defaultSpaceId ?? EMPTY_SETTINGS.defaultSpaceId,
            language: settings.language ?? EMPTY_SETTINGS.language,
            ...(workbench === undefined ? {} : { workbench }),
          };
          break;
        }
        default:
          throw new DataError('数据库含有未知记录，已停止写入以保护原数据。', 'SCHEMA');
      }
    }
    snapshot.spaces.sort((a, b) => a.createdAt - b.createdAt || a.id.localeCompare(b.id));
    snapshot.navigation.sort((a, b) => a.order - b.order || a.id.localeCompare(b.id));
    snapshot.notes.sort((a, b) => b.updatedAt - a.updatedAt);
    snapshot.noteHistory.sort((a, b) => b.createdAt - a.createdAt);
    snapshot.todoLists.sort((a, b) => a.createdAt - b.createdAt || a.id.localeCompare(b.id));
    snapshot.todoTasks.sort((a, b) => b.createdAt - a.createdAt || a.id.localeCompare(b.id));
    snapshot.calendars.sort((a, b) => a.createdAt - b.createdAt || a.id.localeCompare(b.id));
    snapshot.calendarEvents.sort(
      (a, b) => a.start.localeCompare(b.start) || a.id.localeCompare(b.id),
    );
    return { revision: revision ?? 0, snapshot, fingerprints, workbenchUpgraded };
  }

  private async encryptedChanges(
    snapshot: Snapshot,
    previous: Map<string, RecordFingerprint>,
  ): Promise<EncryptedChanges> {
    const key = await this.key();
    const records: Promise<EncryptedRecord>[] = [];
    const deleted = new Set(previous.keys());
    const add = (namespace: string, id: string, space: string, value: unknown) => {
      const recordKey = `${namespace}:${id}`;
      deleted.delete(recordKey);
      const before = previous.get(recordKey);
      if (!before || before.space !== space || before.serialized !== JSON.stringify(value)) {
        records.push(encryptRecord(key, this.databaseName, namespace, id, space, value));
      }
    };
    snapshot.spaces.forEach((item) => add('spaces', item.id, item.id, item));
    snapshot.navigation.forEach((item) => add('navigation', item.id, item.spaceId, item));
    snapshot.notes.forEach((item) => add('notes', item.id, 'global', item));
    snapshot.noteHistory.forEach((item) => add('note_history', item.id, 'global', item));
    snapshot.todoLists.forEach((item) => add('todo_lists', item.id, 'global', item));
    snapshot.todoTasks.forEach((item) => add('todo_tasks', item.id, 'global', item));
    snapshot.calendars.forEach((item) => add('calendars', item.id, 'global', item));
    snapshot.calendarEvents.forEach((item) => add('calendar_events', item.id, 'global', item));
    add('settings', 'settings', 'local', snapshot.settings);
    return { records: await Promise.all(records), deleted: [...deleted] };
  }

  private async commit(expectedRevision: number, changes: EncryptedChanges): Promise<boolean> {
    // Changed records were encrypted before this transaction. Unchanged ciphertext stays untouched.
    const db = await this.open();
    const transaction = db.transaction(['records', 'meta'], 'readwrite');
    const done = completed(transaction);
    try {
      const meta = transaction.objectStore('meta');
      const revision = ((await request(meta.get('revision'))) as number | undefined) ?? 0;
      if (revision !== expectedRevision) {
        await done;
        return false;
      }
      const store = transaction.objectStore('records');
      changes.deleted.forEach((recordKey) => store.delete(recordKey));
      changes.records.forEach((record) => store.put(record));
      meta.put(revision + 1, 'revision');
      await done;
      return true;
    } catch (error) {
      // put() can also fail synchronously, after other puts/deletes have been queued.
      // Explicit abort protects the previous snapshot in that case as well.
      try {
        transaction.abort();
      } catch {
        /* Already aborted or completed. */
      }
      await done.catch(() => undefined);
      throw error;
    }
  }

  private async mutate<T>(operation: (snapshot: Snapshot) => T): Promise<T> {
    // Revision compare-and-swap is checked inside the same IDB transaction as all writes.
    // Concurrent extension pages retry from the newest data rather than overwriting each other.
    for (let attempt = 0; attempt < 24; attempt += 1) {
      const { revision, snapshot, fingerprints } = await this.load(true);
      const result = operation(snapshot);
      const changes = await this.encryptedChanges(snapshot, fingerprints);
      if (await this.commit(revision, changes)) {
        this.notify();
        return clone(result);
      }
    }
    throw new DataError(
      '其他 Tabvo 页面正在频繁写入，请稍后重试。原数据未更改。',
      'CONCURRENT_WRITE',
    );
  }

  private ensureInitialized(): Promise<void> {
    if (!this.initialization) {
      this.initialization = (async () => {
        const existing = await this.load();
        if (
          existing.snapshot.spaces.length &&
          existing.snapshot.settings.workbench !== undefined &&
          !existing.workbenchUpgraded
        )
          return;
        await this.mutate((snapshot) => {
          if (!snapshot.spaces.length) {
            const space: Space = {
              id: 'space-default',
              name: '个人空间',
              color: '#D9C7A8',
              icon: '●',
              createdAt: Date.now(),
            };
            snapshot.spaces.push(space);
            snapshot.settings = {
              ...EMPTY_SETTINGS,
              currentSpaceId: space.id,
              defaultSpaceId: space.id,
            };
          }
          if (snapshot.settings.workbench === undefined) {
            snapshot.settings.workbench = this.validateWorkbench(this.defaultWorkbench());
          }
        });
      })();
      void this.initialization.catch(() => {
        this.initialization = undefined;
      });
    }
    return this.initialization;
  }

  async initialize(): Promise<Snapshot> {
    return this.readSnapshot();
  }

  async readSnapshot(): Promise<Snapshot> {
    await this.ensureInitialized();
    const current = await this.load();
    if (!current.workbenchUpgraded) return current.snapshot;
    // Re-registering a module can retire old sizes after initialization was cached.
    await this.mutate(() => undefined);
    return (await this.load()).snapshot;
  }

  async createSpace(input: { name?: string; color?: string; icon?: string } = {}): Promise<Space> {
    await this.ensureInitialized();
    const id = makeId();
    const createdAt = Date.now();
    return this.mutate((snapshot) => {
      const space: Space = {
        id,
        name: uniqueSpaceName(snapshot, input.name),
        color: spaceColor(input.color ?? '#D9C7A8'),
        icon: input.icon?.slice(0, 40) || '●',
        createdAt,
      };
      snapshot.spaces.push(space);
      snapshot.settings.currentSpaceId = id;
      return space;
    });
  }

  async updateSpace(
    id: string,
    patch: Partial<Pick<Space, 'name' | 'color' | 'icon'>>,
  ): Promise<Space> {
    await this.ensureInitialized();
    return this.mutate((snapshot) => {
      const space = requireSpace(snapshot, id);
      if (patch.name !== undefined) {
        const name = patch.name.trim().slice(0, 80);
        if (!name) throw new DataError('Space 名称不能为空。');
        if (snapshot.spaces.some((item) => item.id !== id && item.name === name))
          throw new DataError('已有同名 Space。', 'DUPLICATE_SPACE');
        space.name = name;
      }
      if (patch.color !== undefined) space.color = spaceColor(patch.color);
      if (patch.icon !== undefined) space.icon = patch.icon.slice(0, 40) || '●';
      return space;
    });
  }

  async deleteSpace(
    id: string,
    options: { action: 'move' | 'delete'; targetSpaceId?: string } = { action: 'move' },
  ): Promise<void> {
    await this.ensureInitialized();
    return this.mutate((snapshot) => {
      requireSpace(snapshot, id);
      if (snapshot.spaces.length <= 1) throw new DataError('至少保留一个 Space。', 'LAST_SPACE');
      const defaultId =
        snapshot.settings.defaultSpaceId === id
          ? snapshot.spaces.find((item) => item.id !== id)!.id
          : snapshot.settings.defaultSpaceId;
      if (options.action === 'move') {
        const targetId = options.targetSpaceId ?? defaultId;
        if (targetId === id) throw new DataError('请选择另一个 Space 接收收藏。');
        requireSpace(snapshot, targetId);
        const maxOrder = Math.max(
          -1,
          ...snapshot.navigation
            .filter((item) => item.spaceId === targetId)
            .map((item) => item.order),
        );
        snapshot.navigation
          .filter((item) => item.spaceId === id)
          .forEach((item, index) => {
            item.spaceId = targetId;
            item.order = maxOrder + index + 1;
          });
      } else if (options.action === 'delete') {
        snapshot.navigation = snapshot.navigation.filter((item) => item.spaceId !== id);
      } else throw new DataError('请选择如何处理 Space 中的收藏。');
      snapshot.spaces = snapshot.spaces.filter((item) => item.id !== id);
      snapshot.settings.defaultSpaceId = defaultId;
      if (snapshot.settings.currentSpaceId === id) snapshot.settings.currentSpaceId = defaultId;
    });
  }

  async createNavigation(input: NewNavigation): Promise<NavigationItem> {
    await this.ensureInitialized();
    const id = makeId();
    return this.mutate((snapshot) => {
      requireSpace(snapshot, input.spaceId);
      if (input.type !== 'site' && input.type !== 'folder')
        throw new DataError('不支持的收藏类型。');
      if (input.order !== undefined && !Number.isFinite(input.order))
        throw new DataError('排序值无效。');
      const folderId = input.folderId ?? null;
      if (input.type === 'folder' && (folderId || input.url))
        throw new DataError('文件夹不能嵌套，也不能含有网址。', 'FOLDER');
      validateFolder(snapshot, input.spaceId, folderId);
      const item: NavigationItem = {
        id,
        type: input.type,
        title: cleanTitle(input.title, input.type === 'folder' ? '新文件夹' : '未命名收藏'),
        spaceId: input.spaceId,
        folderId,
        order:
          input.order ??
          Math.max(
            -1,
            ...snapshot.navigation
              .filter((item) => item.spaceId === input.spaceId)
              .map((item) => item.order),
          ) + 1,
      };
      if (input.type === 'site') item.url = normalizeWebUrl(input.url ?? '');
      if (input.icon) item.icon = input.icon.slice(0, 500);
      snapshot.navigation.push(item);
      return item;
    });
  }

  async updateNavigation(
    id: string,
    patch: Partial<
      Pick<NavigationItem, 'title' | 'url' | 'icon' | 'folderId' | 'spaceId' | 'order'>
    >,
  ): Promise<NavigationItem> {
    await this.ensureInitialized();
    return this.mutate((snapshot) => {
      const item = snapshot.navigation.find((value) => value.id === id);
      if (!item) throw new DataError('这个收藏已不存在。', 'NOT_FOUND');
      const targetSpaceId = patch.spaceId ?? item.spaceId;
      requireSpace(snapshot, targetSpaceId);
      if (item.type === 'folder') {
        if (patch.url !== undefined || patch.folderId)
          throw new DataError('文件夹不能嵌套，也不能含有网址。', 'FOLDER');
        snapshot.navigation
          .filter((value) => value.folderId === id)
          .forEach((value) => {
            value.spaceId = targetSpaceId;
          });
      } else {
        const targetFolderId =
          patch.folderId !== undefined
            ? patch.folderId
            : targetSpaceId === item.spaceId
              ? item.folderId
              : null;
        validateFolder(snapshot, targetSpaceId, targetFolderId);
        item.folderId = targetFolderId;
        if (patch.url !== undefined) item.url = normalizeWebUrl(patch.url);
      }
      item.spaceId = targetSpaceId;
      if (patch.title !== undefined) item.title = cleanTitle(patch.title, '未命名');
      if (patch.icon !== undefined) item.icon = patch.icon.slice(0, 500);
      if (patch.order !== undefined) {
        if (!Number.isFinite(patch.order)) throw new DataError('排序值无效。');
        item.order = patch.order;
      }
      return item;
    });
  }

  /** Move a site within its Space, with source and destination ordering committed together. */
  async moveNavigation(
    id: string,
    options: { folderId: string | null; beforeId?: string | null; expectedSpaceId?: string },
  ): Promise<void> {
    await this.ensureInitialized();
    return this.mutate((snapshot) => {
      const site = requireNavigationSite(snapshot, id);
      if (options.expectedSpaceId !== undefined && site.spaceId !== options.expectedSpaceId)
        throw new DataError('收藏所属的 Space 已发生变化，请刷新后重试。', 'NAVIGATION_SPACE');
      placeNavigationSite(snapshot, site, options.folderId, options.beforeId);
    });
  }

  /** Group root sites, or place a source immediately after a target in its existing folder. */
  async groupNavigation(
    sourceId: string,
    targetId: string,
    title?: string,
    expectedSpaceId?: string,
  ): Promise<NavigationItem> {
    await this.ensureInitialized();
    const folderId = makeId();
    return this.mutate((snapshot) => {
      const source = requireNavigationSite(snapshot, sourceId);
      const target = requireNavigationSite(snapshot, targetId);
      if (
        expectedSpaceId !== undefined &&
        (source.spaceId !== expectedSpaceId || target.spaceId !== expectedSpaceId)
      )
        throw new DataError('收藏所属的 Space 已发生变化，请刷新后重试。', 'NAVIGATION_SPACE');
      if (source.id === target.id)
        throw new DataError('请选择另一个收藏网页进行分组。', 'NAVIGATION_TARGET');
      if (source.spaceId !== target.spaceId)
        throw new DataError('只能整理同一 Space 中的收藏。', 'NAVIGATION_SPACE');
      if (target.folderId !== null) {
        validateFolder(snapshot, target.spaceId, target.folderId);
        const siblings = navigationSiblings(snapshot, target.spaceId, target.folderId).filter(
          (item) => item.id !== source.id,
        );
        const targetIndex = siblings.findIndex((item) => item.id === target.id);
        placeNavigationSite(snapshot, source, target.folderId, siblings[targetIndex + 1]?.id);
        return snapshot.navigation.find((item) => item.id === target.folderId)!;
      }
      const previousFolderId = source.folderId;
      const root = navigationSiblings(snapshot, target.spaceId, null).filter(
        (item) => item.id !== source.id,
      );
      const folder: NavigationItem = {
        id: folderId,
        type: 'folder',
        title: newNavigationFolderTitle(snapshot, target.spaceId, title),
        folderId: null,
        spaceId: target.spaceId,
        order: target.order,
      };
      root.splice(
        root.findIndex((item) => item.id === target.id),
        1,
        folder,
      );
      if (previousFolderId !== null)
        orderNavigation(
          navigationSiblings(snapshot, source.spaceId, previousFolderId).filter(
            (item) => item.id !== source.id,
          ),
        );
      target.folderId = folder.id;
      source.folderId = folder.id;
      orderNavigation([target, source]);
      orderNavigation(root);
      snapshot.navigation.push(folder);
      return folder;
    });
  }

  async deleteNavigation(
    id: string,
    options: { moveToFolderId?: string | null } = {},
  ): Promise<void> {
    await this.ensureInitialized();
    return this.mutate((snapshot) => {
      const item = snapshot.navigation.find((value) => value.id === id);
      if (!item) return;
      if (item.type === 'folder') {
        const targetId = options.moveToFolderId ?? null;
        if (targetId === id) throw new DataError('不能把文件夹内容移到被删除的文件夹。');
        validateFolder(snapshot, item.spaceId, targetId);
        snapshot.navigation
          .filter((value) => value.folderId === id)
          .forEach((value) => {
            value.folderId = targetId;
          });
      }
      snapshot.navigation = snapshot.navigation.filter((value) => value.id !== id);
    });
  }

  private requireCalendar(snapshot: Snapshot, id: string): Calendar {
    const calendar = snapshot.calendars.find((item) => item.id === id);
    if (!calendar) throw new DataError('这个日历已不存在。', 'NOT_FOUND');
    return calendar;
  }

  private requireCalendarEvent(snapshot: Snapshot, id: string): CalendarEvent {
    const event = snapshot.calendarEvents.find((item) => item.id === id);
    if (!event) throw new DataError('这项日程已不存在。', 'NOT_FOUND');
    return event;
  }

  private validateCalendarLimits(snapshot: Snapshot): void {
    if (
      snapshot.calendars.length > CALENDAR_LIMITS.calendars ||
      snapshot.calendarEvents.length > CALENDAR_LIMITS.events
    )
      throw new DataError('日历或日程数量已达上限，请先整理后重试。', 'CALENDAR_LIMIT');
    if (sizeOf(snapshot.calendars) + sizeOf(snapshot.calendarEvents) > CALENDAR_LIMITS.bytes)
      throw new DataError('日历数据已达到 8 MiB，请缩减备注后重试。', 'CALENDAR_LIMIT');
  }

  async createCalendar(title: string, color = '#ff6a4d'): Promise<Calendar> {
    const cleanTitle = calendarTitle(title, 80);
    if (typeof color !== 'string') throw new DataError('请选择有效的日历颜色。');
    const cleanColor = spaceColor(color);
    await this.ensureInitialized();
    return this.mutate((snapshot) => {
      const now = Date.now();
      const calendar: Calendar = {
        id: makeId(),
        title: cleanTitle,
        color: cleanColor,
        createdAt: now,
        updatedAt: now,
      };
      snapshot.calendars.push(calendar);
      this.validateCalendarLimits(snapshot);
      return calendar;
    });
  }

  async updateCalendar(id: string, patch: { title?: string; color?: string }): Promise<Calendar> {
    if (
      !patch ||
      typeof patch !== 'object' ||
      Array.isArray(patch) ||
      Object.keys(patch).some((key) => !['title', 'color'].includes(key))
    )
      throw new DataError('日历信息无效。');
    const clean: { title?: string; color?: string } = {};
    if (Object.hasOwn(patch, 'title')) clean.title = calendarTitle(patch.title, 80);
    if (Object.hasOwn(patch, 'color')) {
      if (typeof patch.color !== 'string') throw new DataError('请选择有效的日历颜色。');
      clean.color = spaceColor(patch.color);
    }
    await this.ensureInitialized();
    return this.mutate((snapshot) => {
      const calendar = this.requireCalendar(snapshot, id);
      Object.assign(calendar, clean);
      calendar.updatedAt = Math.max(Date.now(), calendar.updatedAt + 1);
      this.validateCalendarLimits(snapshot);
      return calendar;
    });
  }

  async deleteCalendar(id: string): Promise<void> {
    await this.ensureInitialized();
    return this.mutate((snapshot) => {
      this.requireCalendar(snapshot, id);
      snapshot.calendars = snapshot.calendars.filter((calendar) => calendar.id !== id);
      snapshot.calendarEvents = snapshot.calendarEvents.filter((event) => event.calendarId !== id);
    });
  }

  async createCalendarEvent(calendarId: string, input: NewCalendarEvent): Promise<CalendarEvent> {
    const clean = parseCalendarEventInput(input);
    await this.ensureInitialized();
    return this.mutate((snapshot) => {
      const calendar = this.requireCalendar(snapshot, calendarId);
      const now = Date.now();
      const event: CalendarEvent = {
        id: makeId(),
        calendarId,
        ...clean,
        revision: 0,
        createdAt: now,
        updatedAt: now,
      };
      snapshot.calendarEvents.push(event);
      calendar.updatedAt = Math.max(now, calendar.updatedAt + 1);
      this.validateCalendarLimits(snapshot);
      return event;
    });
  }

  async updateCalendarEvent(
    id: string,
    patch: CalendarEventPatch,
    expectedRevision: number,
  ): Promise<CalendarEvent> {
    assertCalendarEventPatch(patch);
    const input = clone(patch);
    await this.ensureInitialized();
    return this.mutate((snapshot) => {
      const event = this.requireCalendarEvent(snapshot, id);
      if (
        !Number.isSafeInteger(expectedRevision) ||
        expectedRevision < 0 ||
        event.revision !== expectedRevision
      )
        throw new DataError(
          '日程已在其他页面修改，当前输入已保留，请读取最新版本后再编辑。',
          'CALENDAR_REVISION',
        );
      const clean = parseCalendarEventInput({
        title: event.title,
        description: event.description,
        allDay: event.allDay,
        start: event.start,
        end: event.end,
        timeZone: event.timeZone,
        ...input,
      });
      Object.assign(event, clean);
      event.revision += 1;
      event.updatedAt = Math.max(Date.now(), event.updatedAt + 1);
      const calendar = this.requireCalendar(snapshot, event.calendarId);
      calendar.updatedAt = Math.max(event.updatedAt, calendar.updatedAt + 1);
      this.validateCalendarLimits(snapshot);
      return event;
    });
  }

  async deleteCalendarEvent(id: string): Promise<void> {
    await this.ensureInitialized();
    return this.mutate((snapshot) => {
      const event = this.requireCalendarEvent(snapshot, id);
      const calendar = this.requireCalendar(snapshot, event.calendarId);
      calendar.updatedAt = Math.max(Date.now(), calendar.updatedAt + 1);
      snapshot.calendarEvents = snapshot.calendarEvents.filter((event) => event.id !== id);
    });
  }

  private requireTodoList(snapshot: Snapshot, id: string): TodoList {
    const list = snapshot.todoLists.find((item) => item.id === id);
    if (!list) throw new DataError('这个清单已不存在。', 'NOT_FOUND');
    return list;
  }

  private requireTodoTask(snapshot: Snapshot, id: string): TodoTask {
    const task = snapshot.todoTasks.find((item) => item.id === id);
    if (!task) throw new DataError('这项待办已不存在。', 'NOT_FOUND');
    return task;
  }

  private validateTodoLimits(snapshot: Snapshot): void {
    if (
      snapshot.todoLists.length > TODO_LIMITS.lists ||
      snapshot.todoTasks.length > TODO_LIMITS.tasks
    )
      throw new DataError('清单或待办数量已达上限，请先整理后重试。', 'TODO_LIMIT');
    if (sizeOf(snapshot.todoLists) + sizeOf(snapshot.todoTasks) > TODO_LIMITS.bytes)
      throw new DataError('待办数据已达到 4 MiB，请缩减备注后重试。', 'TODO_LIMIT');
  }

  async createTodoList(title: string): Promise<TodoList> {
    const clean = cleanTodoTitle(title, 80);
    await this.ensureInitialized();
    return this.mutate((snapshot) => {
      const now = Date.now();
      const list: TodoList = { id: makeId(), title: clean, createdAt: now, updatedAt: now };
      snapshot.todoLists.push(list);
      this.validateTodoLimits(snapshot);
      return list;
    });
  }

  async updateTodoList(id: string, title: string): Promise<TodoList> {
    const clean = cleanTodoTitle(title, 80);
    await this.ensureInitialized();
    return this.mutate((snapshot) => {
      const list = this.requireTodoList(snapshot, id);
      list.title = clean;
      list.updatedAt = Math.max(Date.now(), list.updatedAt + 1);
      this.validateTodoLimits(snapshot);
      return list;
    });
  }

  /** An explicit list deletion also deletes its tasks, never another list's data. */
  async deleteTodoList(id: string): Promise<void> {
    await this.ensureInitialized();
    return this.mutate((snapshot) => {
      this.requireTodoList(snapshot, id);
      snapshot.todoLists = snapshot.todoLists.filter((item) => item.id !== id);
      snapshot.todoTasks = snapshot.todoTasks.filter((item) => item.listId !== id);
    });
  }

  async createTodoTask(listId: string, input: NewTodoTask): Promise<TodoTask> {
    const clean = parseTodoTaskInput(input, false);
    await this.ensureInitialized();
    return this.mutate((snapshot) => {
      const list = this.requireTodoList(snapshot, listId);
      const now = Date.now();
      const task: TodoTask = {
        id: makeId(),
        listId,
        ...clean,
        completed: false,
        revision: 0,
        createdAt: now,
        updatedAt: now,
      };
      snapshot.todoTasks.push(task);
      list.updatedAt = Math.max(now, list.updatedAt + 1);
      this.validateTodoLimits(snapshot);
      return task;
    });
  }

  /** Editing fields requires the version the user actually opened. */
  async updateTodoTask(
    id: string,
    patch: TodoTaskPatch,
    expectedRevision: number,
  ): Promise<TodoTask> {
    const clean = parseTodoTaskInput(patch, true);
    await this.ensureInitialized();
    return this.mutate((snapshot) => {
      const task = this.requireTodoTask(snapshot, id);
      if (
        !Number.isSafeInteger(expectedRevision) ||
        expectedRevision < 0 ||
        task.revision !== expectedRevision
      )
        throw new DataError(
          '待办已在其他页面修改。当前输入已保留，请重新读取后再编辑。',
          'TODO_REVISION',
        );
      Object.assign(task, clean);
      task.revision += 1;
      task.updatedAt = Math.max(Date.now(), task.updatedAt + 1);
      const list = this.requireTodoList(snapshot, task.listId);
      list.updatedAt = Math.max(task.updatedAt, list.updatedAt + 1);
      this.validateTodoLimits(snapshot);
      return task;
    });
  }

  /** Patch only completion on the latest record, preserving concurrent text edits. */
  async setTodoTaskCompleted(id: string, completed: boolean): Promise<TodoTask> {
    if (typeof completed !== 'boolean') throw new DataError('待办状态无效。', 'TODO_STATUS');
    await this.ensureInitialized();
    return this.mutate((snapshot) => {
      const task = this.requireTodoTask(snapshot, id);
      if (task.completed === completed) return task;
      task.completed = completed;
      task.revision += 1;
      task.updatedAt = Math.max(Date.now(), task.updatedAt + 1);
      const list = this.requireTodoList(snapshot, task.listId);
      list.updatedAt = Math.max(task.updatedAt, list.updatedAt + 1);
      this.validateTodoLimits(snapshot);
      return task;
    });
  }

  async setTodoTaskImportant(id: string, important: boolean): Promise<TodoTask> {
    if (typeof important !== 'boolean') throw new DataError('重要标记无效。', 'TODO_STATUS');
    await this.ensureInitialized();
    return this.mutate((snapshot) => {
      const task = this.requireTodoTask(snapshot, id);
      if ((task.important ?? false) === important) return task;
      task.important = important;
      task.revision += 1;
      task.updatedAt = Math.max(Date.now(), task.updatedAt + 1);
      const list = this.requireTodoList(snapshot, task.listId);
      list.updatedAt = Math.max(task.updatedAt, list.updatedAt + 1);
      this.validateTodoLimits(snapshot);
      return task;
    });
  }

  async setTodoTaskMyDay(id: string, date: string | null): Promise<TodoTask> {
    const clean = parseTodoDueDate(date);
    await this.ensureInitialized();
    return this.mutate((snapshot) => {
      const task = this.requireTodoTask(snapshot, id);
      if ((task.myDayDate ?? null) === clean) return task;
      task.myDayDate = clean;
      task.revision += 1;
      task.updatedAt = Math.max(Date.now(), task.updatedAt + 1);
      const list = this.requireTodoList(snapshot, task.listId);
      list.updatedAt = Math.max(task.updatedAt, list.updatedAt + 1);
      this.validateTodoLimits(snapshot);
      return task;
    });
  }

  async moveTodoTask(id: string, listId: string): Promise<TodoTask> {
    await this.ensureInitialized();
    return this.mutate((snapshot) => {
      const task = this.requireTodoTask(snapshot, id);
      const destination = this.requireTodoList(snapshot, listId);
      if (task.listId === listId) return task;
      const previous = this.requireTodoList(snapshot, task.listId);
      task.listId = listId;
      task.revision += 1;
      task.updatedAt = Math.max(Date.now(), task.updatedAt + 1);
      previous.updatedAt = Math.max(task.updatedAt, previous.updatedAt + 1);
      destination.updatedAt = Math.max(task.updatedAt, destination.updatedAt + 1);
      this.validateTodoLimits(snapshot);
      return task;
    });
  }

  async deleteTodoTask(id: string): Promise<void> {
    await this.ensureInitialized();
    return this.mutate((snapshot) => {
      const task = this.requireTodoTask(snapshot, id);
      const list = this.requireTodoList(snapshot, task.listId);
      list.updatedAt = Math.max(Date.now(), list.updatedAt + 1);
      snapshot.todoTasks = snapshot.todoTasks.filter((item) => item.id !== id);
    });
  }

  async createNote(
    input: { title?: string; body?: string } = {},
    source?: NoteSourceUpdate,
  ): Promise<Note> {
    const binding = source && { instanceId: source.instanceId, updateConfig: source.updateConfig };
    await this.ensureInitialized();
    const note: Note = {
      id: makeId(),
      title: cleanTitle(input.title ?? '', '未命名便笺'),
      body: input.body ?? '',
      updatedAt: Date.now(),
    };
    return this.mutate((snapshot) => {
      if (binding) {
        const workbench = snapshot.settings.workbench!;
        const current = workbench.instances.find((item) => item.instanceId === binding.instanceId);
        if (!current) throw new DataError('来源组件已不存在，便笺尚未保存。', 'NOT_FOUND');
        const config = binding.updateConfig(clone(current.config), note.id);
        const candidate = this.validateWorkbench({
          ...workbench,
          instances: workbench.instances.map((item) =>
            item.instanceId === current.instanceId ? { ...current, config } : item,
          ),
        });
        const canonical = candidate.instances.find(
          (item) => item.instanceId === current.instanceId,
        )!;
        if (serializeWidgetConfig(canonical.config) !== serializeWidgetConfig(current.config))
          snapshot.settings.workbench = this.validateWorkbench({
            ...candidate,
            revision: workbench.revision + 1,
            instances: candidate.instances.map((item) =>
              item.instanceId === current.instanceId
                ? { ...item, revision: current.revision + 1 }
                : item,
            ),
          });
      }
      snapshot.notes.unshift(clone(note));
      validateNoteSizes(snapshot);
      return note;
    });
  }

  private addHistory(snapshot: Snapshot, note: Note): void {
    const latest = Math.max(
      0,
      ...snapshot.noteHistory
        .filter((item) => item.noteId === note.id)
        .map((item) => item.createdAt),
    );
    const history: NoteHistory = {
      id: makeId(),
      noteId: note.id,
      title: note.title,
      body: note.body,
      createdAt: Math.max(Date.now(), latest + 1),
    };
    const own = [history, ...snapshot.noteHistory.filter((item) => item.noteId === note.id)].slice(
      0,
      LIMITS.noteHistoryVersions,
    );
    snapshot.noteHistory = [
      ...own,
      ...snapshot.noteHistory.filter((item) => item.noteId !== note.id),
    ];
  }

  async updateNote(id: string, patch: Partial<Pick<Note, 'title' | 'body'>>): Promise<Note> {
    await this.ensureInitialized();
    return this.mutate((snapshot) => {
      const note = snapshot.notes.find((value) => value.id === id);
      if (!note) throw new DataError('这篇便笺已不存在。', 'NOT_FOUND');
      const title = patch.title === undefined ? note.title : cleanTitle(patch.title, '未命名便笺');
      const body = patch.body ?? note.body;
      if (title === note.title && body === note.body) return note;
      this.addHistory(snapshot, note);
      Object.assign(note, { title, body, updatedAt: Date.now() });
      validateNoteSizes(snapshot);
      return note;
    });
  }

  async deleteNote(id: string): Promise<void> {
    await this.ensureInitialized();
    return this.mutate((snapshot) => {
      snapshot.notes = snapshot.notes.filter((item) => item.id !== id);
      snapshot.noteHistory = snapshot.noteHistory.filter((item) => item.noteId !== id);
    });
  }

  async restoreNoteHistory(noteId: string, historyId: string): Promise<Note> {
    await this.ensureInitialized();
    return this.mutate((snapshot) => {
      const note = snapshot.notes.find((item) => item.id === noteId);
      const version = snapshot.noteHistory.find(
        (item) => item.id === historyId && item.noteId === noteId,
      );
      if (!note || !version) throw new DataError('找不到这篇便笺或历史版本。', 'NOT_FOUND');
      const restored = { title: version.title, body: version.body };
      this.addHistory(snapshot, note);
      Object.assign(note, restored, { updatedAt: Date.now() });
      validateNoteSizes(snapshot);
      return note;
    });
  }

  async updateSettings(
    patch: Partial<Pick<Settings, 'currentSpaceId' | 'language'>>,
  ): Promise<Settings> {
    await this.ensureInitialized();
    return this.mutate((snapshot) => {
      if (patch.currentSpaceId !== undefined) {
        requireSpace(snapshot, patch.currentSpaceId);
        snapshot.settings.currentSpaceId = patch.currentSpaceId;
      }
      if (patch.language !== undefined) {
        if (!['zh-CN', 'en'].includes(patch.language)) throw new DataError('不支持的语言。');
        snapshot.settings.language = patch.language;
      }
      return snapshot.settings;
    });
  }

  /** Commit the instance and its occupied cells together; IDs are generated by the host. */
  async createWidget(
    instance: WidgetInstance,
    placement: WidgetPlacement,
  ): Promise<WidgetInstance> {
    await this.ensureInitialized();
    validateWidgetJson(instance.config);
    const input = clone(instance);
    const cells = clone(placement);
    return this.mutate((snapshot) => {
      const workbench = snapshot.settings.workbench!;
      if (workbench.instances.some((item) => item.instanceId === input.instanceId))
        throw new DataError('这个组件实例已存在。', 'WIDGET_EXISTS');
      if (input.revision !== 0 || cells.instanceId !== input.instanceId)
        throw new DataError('新组件实例的版本或布局无效。', 'WORKBENCH_LAYOUT');
      const next = this.validateWorkbench({
        revision: workbench.revision + 1,
        instances: [...workbench.instances, input],
        layout: [...workbench.layout, cells],
      });
      snapshot.settings.workbench = next;
      return next.instances.find((item) => item.instanceId === input.instanceId)!;
    });
  }

  private requireWidget(
    workbench: WorkbenchState,
    instanceId: string,
    expectedRevision: number,
  ): WidgetInstance {
    const instance = workbench.instances.find((item) => item.instanceId === instanceId);
    if (!instance) throw new DataError('这个组件实例已不存在。', 'NOT_FOUND');
    if (
      !Number.isSafeInteger(expectedRevision) ||
      expectedRevision < 0 ||
      instance.revision !== expectedRevision
    )
      throw new DataError('组件已在其他页面修改，请刷新后重试。', 'WIDGET_REVISION');
    return instance;
  }

  async removeWidget(instanceId: string, expectedRevision: number): Promise<void> {
    await this.ensureInitialized();
    return this.mutate((snapshot) => {
      const workbench = snapshot.settings.workbench!;
      this.requireWidget(workbench, instanceId, expectedRevision);
      snapshot.settings.workbench = this.validateWorkbench({
        revision: workbench.revision + 1,
        instances: workbench.instances.filter((item) => item.instanceId !== instanceId),
        layout: workbench.layout.filter((item) => item.instanceId !== instanceId),
      });
    });
  }

  async updateWidgetConfig(
    instanceId: string,
    config: WidgetInstance['config'],
    expectedRevision: number,
  ): Promise<WidgetInstance> {
    await this.ensureInitialized();
    validateWidgetJson(config);
    const input = clone(config);
    return this.mutate((snapshot) => {
      const workbench = snapshot.settings.workbench!;
      const current = this.requireWidget(workbench, instanceId, expectedRevision);
      const next = this.validateWorkbench({
        revision: workbench.revision + 1,
        instances: workbench.instances.map((item) =>
          item.instanceId === instanceId
            ? { ...current, config: input, revision: current.revision + 1 }
            : item,
        ),
        layout: workbench.layout,
      });
      snapshot.settings.workbench = next;
      return next.instances.find((item) => item.instanceId === instanceId)!;
    });
  }

  async changeWidgetSize(
    instanceId: string,
    sizeId: string,
    placement: WidgetPlacement,
    expectedRevision: number,
  ): Promise<WidgetInstance> {
    await this.ensureInitialized();
    const cells = clone(placement);
    return this.mutate((snapshot) => {
      const workbench = snapshot.settings.workbench!;
      const current = this.requireWidget(workbench, instanceId, expectedRevision);
      if (cells.instanceId !== instanceId)
        throw new DataError('组件尺寸与布局不匹配。', 'WORKBENCH_LAYOUT');
      const next = this.validateWorkbench({
        revision: workbench.revision + 1,
        instances: workbench.instances.map((item) =>
          item.instanceId === instanceId
            ? { ...current, sizeId, revision: current.revision + 1 }
            : item,
        ),
        layout: workbench.layout.map((item) => (item.instanceId === instanceId ? cells : item)),
      });
      snapshot.settings.workbench = next;
      return next.instances.find((item) => item.instanceId === instanceId)!;
    });
  }

  /** Layout-only writes are merged into the newest instances on every CAS attempt. */
  async saveWorkbenchLayout(layout: readonly WidgetPlacement[]): Promise<void> {
    await this.ensureInitialized();
    const cells = clone(layout);
    return this.mutate((snapshot) => {
      snapshot.settings.workbench = this.validateWorkbench({
        revision: snapshot.settings.workbench!.revision + 1,
        instances: snapshot.settings.workbench!.instances,
        layout: cells,
      });
    });
  }

  /** Finish a complete edit draft only if no other page changed this workbench. */
  async saveWorkbench(
    state: WorkbenchState,
    expectedWorkbenchRevision: number,
  ): Promise<WorkbenchState> {
    await this.ensureInitialized();
    if (!state || !Array.isArray(state.instances) || !Array.isArray(state.layout))
      throw new DataError('工作台实例和布局必须为数组。', 'WORKBENCH_LAYOUT');
    for (const instance of state.instances) {
      if (!instance || typeof instance !== 'object')
        throw new DataError('工作台实例无效。', 'WORKBENCH_LAYOUT');
      validateWidgetJson(instance.config);
    }
    const input = clone(state);
    return this.mutate((snapshot) => {
      const current = snapshot.settings.workbench!;
      if (
        !Number.isSafeInteger(expectedWorkbenchRevision) ||
        expectedWorkbenchRevision < 0 ||
        current.revision !== expectedWorkbenchRevision
      )
        throw new DataError('工作台已在其他页面修改，请刷新后重试。', 'WORKBENCH_REVISION');
      const previous = new Map(current.instances.map((item) => [item.instanceId, item]));
      const candidate = this.validateWorkbench({
        ...input,
        revision: current.revision + 1,
        instances: input.instances.map((item) => {
          const before = previous.get(item.instanceId);
          if (before && before.componentType !== item.componentType)
            throw new DataError('组件实例的类型不可更改，请创建新实例。', 'WIDGET_TYPE');
          return { ...item, revision: before?.revision ?? 0 };
        }),
      });
      const next = this.validateWorkbench({
        ...candidate,
        instances: candidate.instances.map((item) => {
          const before = previous.get(item.instanceId);
          const changed =
            before &&
            (before.sizeId !== item.sizeId ||
              before.configVersion !== item.configVersion ||
              serializeWidgetConfig(before.config) !== serializeWidgetConfig(item.config));
          return { ...item, revision: before ? before.revision + (changed ? 1 : 0) : 0 };
        }),
      });
      snapshot.settings.workbench = next;
      return next;
    });
  }

  async close(): Promise<void> {
    this.channel?.close();
    this.channel = undefined;
    this.listeners.clear();
    if (this.database) (await this.database).close();
    this.database = undefined;
    this.deviceKey = undefined;
    this.initialization = undefined;
  }
}

export type {
  Snapshot,
  Calendar,
  CalendarEvent,
  NewCalendarEvent,
  CalendarEventPatch,
  TodoList,
  TodoTask,
  TodoStep,
  NewTodoTask,
  TodoTaskPatch,
  Space,
  Note,
  NoteHistory,
  NavigationItem,
  Settings,
  NewNavigation,
  WorkbenchState,
  WidgetInstance,
  WidgetPlacement,
} from './types';
export type { NavigationItem as Navigation } from './types';

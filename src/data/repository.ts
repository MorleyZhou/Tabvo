import {
  DATABASE_NAME,
  SCHEMA_VERSION,
  decryptRecord,
  encryptRecord,
  generateDeviceKey,
  type EncryptedRecord,
} from './crypto';
import type {
  LocalSession,
  NavigationItem,
  NewNavigation,
  NewSession,
  Note,
  NoteHistory,
  Settings,
  Snapshot,
  Space,
  WorkbenchLayoutItem,
} from './types';

export const LIMITS = Object.freeze({
  noteHistoryVersions: 20,
  noteVersionBytes: 768 * 1024,
  noteBytes: 4 * 1024 * 1024,
  allNotesBytes: 16 * 1024 * 1024,
  sessions: 50,
  sessionTabs: 500,
  allSessionTabs: 2000,
  sessionBytes: 4 * 1024 * 1024,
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

const encoder = new TextEncoder();
const sizeOf = (value: unknown) => encoder.encode(JSON.stringify(value)).byteLength;
const makeId = () => crypto.randomUUID();
const clone = <T>(value: T): T => structuredClone(value);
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
  searchEngine: 'google',
};
const emptySnapshot = (): Snapshot => ({
  spaces: [],
  navigation: [],
  notes: [],
  noteHistory: [],
  sessions: [],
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

function normalizeSessionUrl(value: string): string {
  const url = new URL(value);
  if (['http:', 'https:'].includes(url.protocol)) return normalizeWebUrl(value);
  if (
    value === 'about:blank' ||
    value === 'about:newtab' ||
    value === 'chrome://newtab/' ||
    value === 'edge://newtab/'
  )
    return value;
  throw new DataError('会话含有不支持恢复的页面地址，请先移除该页面。', 'SESSION_URL');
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

function validateSessionSizes(sessions: LocalSession[]): void {
  if (sessions.length > LIMITS.sessions)
    throw new DataError('最多保存 50 个本机会话，请先删除一个会话。', 'SESSION_COUNT_LIMIT');
  if (sessions.some((item) => item.tabs.length > LIMITS.sessionTabs))
    throw new DataError('每个会话最多保存 500 个标签页。', 'SESSION_TAB_LIMIT');
  if (sessions.reduce((sum, item) => sum + item.tabs.length, 0) > LIMITS.allSessionTabs)
    throw new DataError('全部会话最多保存 2000 个标签页。', 'SESSION_TOTAL_TAB_LIMIT');
  if (sizeOf(sessions) > LIMITS.sessionBytes)
    throw new DataError('本机会话总量最多为 4 MiB。', 'SESSION_SIZE_LIMIT');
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

function spaceColor(value: string): string {
  if (!/^#[\da-f]{6}$/i.test(value)) throw new DataError('主题色必须是六位十六进制颜色。', 'COLOR');
  return value;
}

function validateWorkbenchLayout(value: unknown): WorkbenchLayoutItem[] {
  const invalid = () =>
    new DataError(
      '工作台布局无效。组件必须唯一、使用整数网格、位于 7 × 5 范围内且互不重叠。',
      'WORKBENCH_LAYOUT',
    );
  if (!Array.isArray(value)) throw invalid();
  const layout: WorkbenchLayoutItem[] = [];
  const seen = new Set<string>();
  for (const raw of value) {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw invalid();
    const { id, x, y, width, height } = raw as Record<string, unknown>;
    if (
      (id !== 'clock' && id !== 'search' && id !== 'notes') ||
      seen.has(id) ||
      typeof x !== 'number' ||
      typeof y !== 'number' ||
      typeof width !== 'number' ||
      typeof height !== 'number' ||
      ![x, y, width, height].every(Number.isInteger) ||
      x < 0 ||
      y < 0 ||
      width < 1 ||
      height < 1 ||
      x + width > 7 ||
      y + height > 5
    )
      throw invalid();
    const allowedSize =
      id === 'notes'
        ? (width === 1 && height === 1) || (width === 2 && (height === 1 || height === 2))
        : width === 3 && height === 1;
    if (!allowedSize) throw invalid();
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
    seen.add(id);
    // Select only the canonical fields so callers cannot persist arbitrary data.
    layout.push({ id, x, y, width, height });
  }
  return layout;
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

  constructor(options: { databaseName?: string; broadcast?: boolean } = {}) {
    this.databaseName = options.databaseName ?? DATABASE_NAME;
    this.broadcast = options.broadcast ?? true;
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
        case 'sessions':
          snapshot.sessions.push(value as LocalSession);
          break;
        case 'settings':
          snapshot.settings = value as Settings;
          break;
        default:
          throw new DataError('数据库含有未知记录，已停止写入以保护原数据。', 'SCHEMA');
      }
    }
    snapshot.spaces.sort((a, b) => a.createdAt - b.createdAt || a.id.localeCompare(b.id));
    snapshot.navigation.sort((a, b) => a.order - b.order || a.id.localeCompare(b.id));
    snapshot.notes.sort((a, b) => b.updatedAt - a.updatedAt);
    snapshot.noteHistory.sort((a, b) => b.createdAt - a.createdAt);
    snapshot.sessions.sort((a, b) => b.createdAt - a.createdAt);
    return { revision: revision ?? 0, snapshot, fingerprints };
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
    snapshot.sessions.forEach((item) => add('sessions', item.id, 'local', item));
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
        if (existing.snapshot.spaces.length) return;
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
        });
      })();
      void this.initialization.catch(() => {
        this.initialization = undefined;
      });
    }
    return this.initialization;
  }

  async initialize(): Promise<Snapshot> {
    await this.ensureInitialized();
    return (await this.load()).snapshot;
  }

  async readSnapshot(): Promise<Snapshot> {
    await this.ensureInitialized();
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

  async createNote(input: { title?: string; body?: string } = {}): Promise<Note> {
    await this.ensureInitialized();
    const note: Note = {
      id: makeId(),
      title: cleanTitle(input.title ?? '', '未命名便笺'),
      body: input.body ?? '',
      updatedAt: Date.now(),
    };
    return this.mutate((snapshot) => {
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

  async saveSession(input: NewSession): Promise<LocalSession> {
    await this.ensureInitialized();
    if (!input.tabs.length) throw new DataError('当前没有可保存的标签页。', 'SESSION_EMPTY');
    if (input.tabs.length > LIMITS.sessionTabs)
      throw new DataError('每个会话最多保存 500 个标签页。', 'SESSION_TAB_LIMIT');
    const groups = (input.groups ?? []).map((group) => ({
      id: String(group.id),
      title: cleanTitle(group.title, '未命名分组'),
      ...(group.color ? { color: String(group.color) } : {}),
    }));
    if (groups.some((group) => !group.id || /^\d+$/.test(group.id)))
      throw new DataError('会话分组必须使用 Tabvo 的自有 ID。', 'SESSION_GROUP');
    const session: LocalSession = {
      id: makeId(),
      title: cleanTitle(input.title, '本机会话'),
      createdAt: Date.now(),
      groups,
      // Explicit field selection prevents transient browser tabId/groupId from reaching storage.
      tabs: input.tabs.map((tab, index) => {
        if (tab.group && !groups.some((group) => group.id === tab.group))
          throw new DataError('会话包含未定义的自有分组。', 'SESSION_GROUP');
        return {
          url: normalizeSessionUrl(tab.url),
          title: cleanTitle(tab.title, tab.url),
          pinned: Boolean(tab.pinned),
          order: index,
          ...(tab.group ? { group: tab.group } : {}),
        };
      }),
    };
    return this.mutate((snapshot) => {
      snapshot.sessions.unshift(clone(session));
      validateSessionSizes(snapshot.sessions);
      return session;
    });
  }

  async deleteSession(id: string): Promise<void> {
    await this.ensureInitialized();
    return this.mutate((snapshot) => {
      snapshot.sessions = snapshot.sessions.filter((item) => item.id !== id);
    });
  }

  async updateSettings(
    patch: Partial<
      Pick<Settings, 'currentSpaceId' | 'language' | 'searchEngine' | 'workbenchLayout'>
    >,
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
      if (patch.searchEngine !== undefined) {
        if (!['google', 'bing', 'duckduckgo'].includes(patch.searchEngine))
          throw new DataError('不支持的搜索引擎。');
        snapshot.settings.searchEngine = patch.searchEngine;
      }
      if (patch.workbenchLayout !== undefined) {
        snapshot.settings.workbenchLayout = validateWorkbenchLayout(patch.workbenchLayout);
      }
      return snapshot.settings;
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

export const repository = new TabvoRepository();

export type {
  Snapshot,
  Space,
  Note,
  NoteHistory,
  NavigationItem,
  LocalSession,
  Settings,
  SessionTab,
  SessionGroup,
  NewNavigation,
  NewSession,
  WorkbenchWidgetId,
  WorkbenchLayoutItem,
} from './types';
export type { NavigationItem as Navigation, LocalSession as Session } from './types';

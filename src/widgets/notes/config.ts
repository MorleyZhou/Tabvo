import type { WidgetInstance, WidgetPreset, WidgetText } from '../../widget-system/contract';

export const NOTES_TYPE = 'notes';
export const NOTES_VIEW_ID = 'notes';
export const NOTES_PROJECTION_ID = 'notes.list';
export const notesTitle = { 'zh-CN': '便笺', en: 'Notes' } as const satisfies WidgetText;
export const notesPresets = [
  {
    id: 'compact-1x1',
    kind: 'small',
    title: { 'zh-CN': '简洁', en: 'Compact' },
    columns: 1,
    rows: 1,
  },
  {
    id: 'list-2x1',
    kind: 'medium',
    title: { 'zh-CN': '列表', en: 'List' },
    columns: 2,
    rows: 1,
  },
  {
    id: 'detail-2x2',
    kind: 'large',
    title: { 'zh-CN': '详细', en: 'Detail' },
    columns: 2,
    rows: 2,
  },
] as const satisfies readonly [WidgetPreset, ...WidgetPreset[]];

/** An empty selection follows all notes; a nonempty selection stays explicit. */
export interface NotesConfig {
  noteIds: string[];
}

const noteIdPattern = /^[A-Za-z0-9_-]{1,100}$/;

export function parseNotesConfig(value: unknown): NotesConfig {
  if (!value || typeof value !== 'object' || Array.isArray(value))
    throw new Error('便笺组件配置无效。');
  const record = value as Record<string, unknown>;
  if (
    Object.keys(record).some((key) => key !== 'noteIds') ||
    !Array.isArray(record.noteIds) ||
    record.noteIds.length > 1_000 ||
    record.noteIds.some((id) => typeof id !== 'string' || !noteIdPattern.test(id))
  )
    throw new Error('便笺组件配置无效。');
  return { noteIds: [...new Set(record.noteIds as string[])] };
}

export const notesConfig = {
  version: 1,
  createDefault: (): NotesConfig => ({ noteIds: [] }),
  parse: parseNotesConfig,
} as const;

/** Card previews and sidebar lists must resolve the same live selection. */
export function selectNotes<Note extends { readonly id: string; readonly updatedAt: number }>(
  notes: readonly Note[],
  config: { readonly noteIds: readonly string[] },
): Note[] {
  const selected = new Set(config.noteIds);
  return notes
    .filter((note) => selected.size === 0 || selected.has(note.id))
    .sort((a, b) => b.updatedAt - a.updatedAt || a.id.localeCompare(b.id));
}

export type NotesSidebarSource =
  | { readonly status: 'global'; readonly config: NotesConfig }
  | {
      readonly status: 'bound';
      readonly sourceInstanceId: string;
      readonly selectedItemId?: string;
      readonly config: NotesConfig;
    }
  | { readonly status: 'invalid'; readonly reason: 'route' | 'missing' | 'config' };

/** Resolve against current persisted instances, never an opening-time filter copy. */
export function resolveNotesSidebarSource(
  params: Readonly<Record<string, unknown>>,
  instances: readonly WidgetInstance[] | undefined,
): NotesSidebarSource {
  if (!Object.prototype.hasOwnProperty.call(params, 'widget'))
    return { status: 'global', config: notesConfig.createDefault() };
  const raw = params.widget;
  if (!raw || typeof raw !== 'object' || Array.isArray(raw))
    return { status: 'invalid', reason: 'route' };
  const route = raw as Record<string, unknown>;
  if (
    route.version !== 1 ||
    typeof route.sourceInstanceId !== 'string' ||
    !noteIdPattern.test(route.sourceInstanceId) ||
    (route.selectedItemId !== undefined &&
      (typeof route.selectedItemId !== 'string' || !noteIdPattern.test(route.selectedItemId))) ||
    Object.keys(route).some(
      (key) => !['version', 'sourceInstanceId', 'selectedItemId'].includes(key),
    )
  )
    return { status: 'invalid', reason: 'route' };
  const instance = instances?.find((value) => value.instanceId === route.sourceInstanceId);
  if (!instance || instance.componentType !== NOTES_TYPE)
    return { status: 'invalid', reason: 'missing' };
  if (
    instance.configVersion !== notesConfig.version ||
    !notesPresets.some((preset) => preset.id === instance.presetId)
  )
    return { status: 'invalid', reason: 'config' };
  try {
    const config = parseNotesConfig(instance.config);
    const selectedItemId =
      typeof route.selectedItemId === 'string' &&
      (config.noteIds.length === 0 || config.noteIds.includes(route.selectedItemId))
        ? route.selectedItemId
        : undefined;
    return {
      status: 'bound',
      sourceInstanceId: instance.instanceId,
      ...(selectedItemId === undefined ? {} : { selectedItemId }),
      config,
    };
  } catch {
    return { status: 'invalid', reason: 'config' };
  }
}

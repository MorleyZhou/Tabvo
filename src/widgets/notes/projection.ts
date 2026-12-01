import type { WidgetSidebarProjection } from '../../widget-system/contract';
import { repository } from '../../data';
import {
  NOTES_PROJECTION_ID,
  NOTES_TYPE,
  notesConfig,
  parseNotesConfig,
  selectNotes,
  type NotesConfig,
} from './config';

export type NotesScope = { readonly noteIds: readonly string[] };
export interface NotesListItem {
  readonly id: string;
  readonly title: string;
  readonly updatedAt: number;
}

let readRevision = 0;

export const notesProjection: WidgetSidebarProjection<NotesConfig, NotesScope, NotesListItem> = {
  id: NOTES_PROJECTION_ID,
  createScope(instance) {
    if (instance.componentType !== NOTES_TYPE || instance.configVersion !== notesConfig.version)
      throw new Error('便笺组件来源已失效。');
    return parseNotesConfig(instance.config);
  },
  parseScope: parseNotesConfig,
  async read(scope, signal) {
    const revision = ++readRevision;
    const config = parseNotesConfig(scope);
    signal.throwIfAborted();
    const snapshot = await repository.readSnapshot();
    signal.throwIfAborted();
    return {
      revision,
      items: selectNotes(snapshot.notes, config).map(({ id, title, updatedAt }) => ({
        id,
        title,
        updatedAt,
      })),
    };
  },
  subscribe(scope, onChange) {
    parseNotesConfig(scope);
    return repository.subscribe(onChange);
  },
};

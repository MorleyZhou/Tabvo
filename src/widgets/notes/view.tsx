import { Button } from '../../components/ui/button';
import { Input } from '../../components/ui/input';
import { useEffect, useState } from 'react';
import { Notebook, ArrowUpRight } from 'lucide-react';
import { createReactView, type ViewProps } from '../../host/react-view';
import { useTabvo, useT, act } from '../../ui/store';
import { notesMeta } from './meta';
import { Empty } from '../../ui/primitives';
import { useComponents } from '../../widget-system/react';
import { useSidebarProjection } from '../../widget-system/useSidebarProjection';
import {
  NOTES_PROJECTION_ID,
  NOTES_TYPE,
  NOTES_VIEW_ID,
  resolveNotesSidebarSource,
  type NotesSidebarSource,
} from './config';
import type { NotesListItem } from './projection';
import { openWorkspaceNote } from './navigation';
import { readWorkspaceSidebarCommand } from '../../platform/workspace-link';
import type { WidgetDocumentSidebarLink } from '../../widget-system/contract';
import './sidebar.css';

/** Sidebar projections never mount note bodies or an editor. */
function Notes({ params }: ViewProps) {
  const { snapshot } = useTabvo();
  const t = useT();
  const registry = useComponents();
  const [query, setQuery] = useState('');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const binding = registry.getWidget(NOTES_TYPE)?.sidebar;
  const available =
    binding?.mode === 'list' &&
    binding.viewId === NOTES_VIEW_ID &&
    binding.projectionId === NOTES_PROJECTION_ID &&
    registry.get(NOTES_TYPE)?.projections?.some((entry) => entry.id === NOTES_PROJECTION_ID);
  const source: NotesSidebarSource = available
    ? resolveNotesSidebarSource(params, snapshot?.settings.workbench?.instances)
    : { status: 'invalid', reason: 'config' };
  const instance =
    source.status === 'bound'
      ? snapshot?.settings.workbench?.instances.find(
          (entry) => entry.instanceId === source.sourceInstanceId,
        )
      : undefined;
  const projection = useSidebarProjection<NotesListItem>(
    registry,
    NOTES_PROJECTION_ID,
    source.status === 'global'
      ? { scope: { noteIds: [] } }
      : source.status === 'bound' && instance
        ? { instance }
        : null,
  );
  const projected = projection.items;
  const sourceKey =
    source.status === 'bound'
      ? source.sourceInstanceId
      : source.status === 'invalid'
        ? `invalid:${source.reason}`
        : 'global';
  const requestedId = source.status === 'bound' ? (source.selectedItemId ?? null) : null;
  const command = readWorkspaceSidebarCommand(params);
  const selectedRequest = requestedId ?? command?.selectedItemId ?? null;
  function openNote(itemId?: string) {
    const link: WidgetDocumentSidebarLink | undefined =
      command || source.status === 'bound'
        ? {
            token: command?.token ?? crypto.randomUUID(),
            ...(source.status === 'bound' ? { sourceInstanceId: source.sourceInstanceId } : {}),
          }
        : undefined;
    return openWorkspaceNote(itemId, link);
  }
  const selectionAllowed = projected.some((note) => note.id === selectedId);
  useEffect(() => {
    setQuery('');
    setSelectedId(selectedRequest);
  }, [sourceKey, selectedRequest]);
  useEffect(() => {
    if (projection.status === 'ready' && selectedId && !selectionAllowed) setSelectedId(null);
  }, [projection.status, selectedId, selectionAllowed]);
  if (!snapshot) return null;
  if (source.status === 'invalid')
    return (
      <div className="notes-view notes-sidebar" role="status">
        <Empty
          icon={<Notebook size={28} strokeWidth={1.5} />}
          title={
            source.reason === 'missing'
              ? t('来源组件已不存在', 'The source widget is no longer available')
              : t('来源组件已失效', 'The source widget is unavailable')
          }
        >
          {t('请从工作台重新打开便笺列表。', 'Open the notes list again from your workspace.')}
        </Empty>
      </div>
    );
  const notes = projected.filter((note) => note.title.toLowerCase().includes(query.toLowerCase()));
  return (
    <div className="notes-view notes-sidebar">
      <div className="section-line">
        <span className="muted">
          {source.status === 'bound' ? t('组件便笺', 'Widget notes') : t('全部便笺', 'All notes')}{' '}
          <small>{projected.length}</small>
        </span>
        <Button
          variant="ghost"
          size="sm"
          aria-label={t('联动工作台', 'Link workspace')}
          title={t('打开便笺工作台', 'Open the notes workspace')}
          onClick={() => act(openNote())}
        >
          {t('联动工作台', 'Link workspace')}
        </Button>
      </div>
      <Input
        className="notes-search"
        aria-label={t('搜索便笺', 'Search notes')}
        placeholder={t('搜索便笺标题', 'Search note titles')}
        value={query}
        onChange={(event) => setQuery(event.target.value)}
      />
      <div className="note-list">
        {notes.map((note) => (
          <div
            className={`note-list-row ${selectionAllowed && note.id === selectedId ? 'selected' : ''}`}
            key={note.id}
          >
            <button
              onClick={() =>
                act(
                  openNote(note.id).then(() => {
                    setSelectedId(note.id);
                  }),
                )
              }
              aria-current={selectionAllowed && note.id === selectedId ? 'page' : undefined}
            >
              <Notebook size={16} />
              <span className="sidebar-note-label">
                <strong>{note.title}</strong>
                <small>
                  <time dateTime={new Date(note.updatedAt).toISOString()}>
                    {new Date(note.updatedAt).toLocaleString(
                      snapshot.settings.language === 'en' ? 'en-US' : 'zh-CN',
                      {
                        month: 'long',
                        day: 'numeric',
                        hour: '2-digit',
                        minute: '2-digit',
                        hour12: false,
                      },
                    )}
                  </time>
                </small>
              </span>
              <ArrowUpRight size={13} className="open-indicator" />
            </button>
          </div>
        ))}
      </div>
      {projection.status === 'loading' && (
        <p className="loading" role="status">
          {t('正在读取便笺…', 'Loading notes…')}
        </p>
      )}
      {(projection.status === 'error' || projection.status === 'unavailable') && (
        <div role="status">
          <p>{t('暂时无法读取便笺列表。', 'The notes list is temporarily unavailable.')}</p>
          <Button variant="ghost" className="text-button" onClick={projection.retry}>
            {t('重试', 'Retry')}
          </Button>
        </div>
      )}
      {projection.status === 'ready' && !notes.length && (
        <Empty
          icon={<Notebook size={28} strokeWidth={1.5} />}
          title={
            query
              ? t('没有找到便笺', 'No notes found')
              : source.config.noteIds.length
                ? t('所选便笺已不存在', 'The selected notes are no longer available')
                : t('让想法有处安放', 'A place for your thoughts')
          }
        >
          {t(
            '从列表打开便笺，在工作台阅读与编辑。',
            'Open a note here to read and edit it in your workspace.',
          )}
        </Empty>
      )}
    </div>
  );
}
export default createReactView(notesMeta, Notes);

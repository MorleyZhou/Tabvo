import { useEffect, useState } from 'react';
import { Notebook, Plus, ArrowUpRight } from '@phosphor-icons/react';
import { createReactView, type ViewProps } from '../../host/react-view';
import { useTabvo, useT, act } from '../../ui/store';
import { notesMeta } from './meta';
import { Empty } from '../../ui/primitives';
import { openWorkspaceNote } from '../../platform/workspace';

/** Sidebar projection only: document bodies and editing belong to the workbench. */
function Notes({ params }: ViewProps) {
  const { snapshot } = useTabvo();
  const t = useT();
  const [query, setQuery] = useState('');
  const [selectedId, setSelectedId] = useState<string | null>(
    typeof params.noteId === 'string' ? params.noteId : null,
  );
  useEffect(() => {
    setSelectedId(typeof params.noteId === 'string' ? params.noteId : null);
  }, [params.noteId]);
  if (!snapshot) return null;
  const notes = [...snapshot.notes]
    .sort((a, b) => b.updatedAt - a.updatedAt)
    .filter((note) => note.title.toLowerCase().includes(query.toLowerCase()));
  return (
    <div className="notes-view">
      <div className="section-line">
        <span className="muted">
          {t('全部便笺 · 全局', 'All notes · Global')} <small>{snapshot.notes.length}</small>
        </span>
        <button
          className="icon-button"
          aria-label={t('新建便笺', 'New note')}
          title={t('在工作台新建便笺', 'Create a note in the workspace')}
          onClick={() => act(openWorkspaceNote())}
        >
          <Plus size={19} />
        </button>
      </div>
      <input
        className="notes-search"
        aria-label={t('搜索便笺', 'Search notes')}
        placeholder={t('搜索便笺标题', 'Search note titles')}
        value={query}
        onChange={(event) => setQuery(event.target.value)}
      />
      <div className="note-list">
        {notes.map((note) => (
          <div
            className={`note-list-row ${note.id === selectedId ? 'selected' : ''}`}
            key={note.id}
          >
            <button
              onClick={() =>
                act(
                  openWorkspaceNote(note.id).then(() => {
                    setSelectedId(note.id);
                  }),
                )
              }
              aria-current={note.id === selectedId ? 'page' : undefined}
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
      {!notes.length && (
        <Empty
          icon={<Notebook size={28} weight="light" />}
          title={
            query
              ? t('没有找到便笺', 'No notes found')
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

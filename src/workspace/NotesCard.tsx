import { ArrowUpRight, Notebook, Plus } from '@phosphor-icons/react';
import { useTabvo, useT } from '../ui/store';
import { navigateWorkspace } from './navigation';
export function NotesCard({ width, height }: { width: number; height: number }) {
  const { snapshot } = useTabvo();
  const t = useT();
  const notes = [...(snapshot?.notes ?? [])].sort((a, b) => b.updatedAt - a.updatedAt);
  const count = width === 1 ? 1 : height > 1 ? 6 : 3;
  return (
    <section className="widget-card notes-card" aria-label={t('便笺卡片', 'Notes card')}>
      <div className="card-heading">
        <span>
          <Notebook size={16} />
          {t('便笺', 'Notes')}
        </span>
        <button
          className="icon-button"
          aria-label={t('新建便笺', 'New note')}
          onClick={() => navigateWorkspace({ kind: 'new-note' })}
        >
          <Plus size={16} />
        </button>
      </div>
      {notes.length ? (
        <div className="card-note-list">
          {notes.slice(0, count).map((note) => (
            <button
              key={note.id}
              onClick={() => navigateWorkspace({ kind: 'note', noteId: note.id })}
            >
              <span className="card-note-copy">
                <strong>{note.title}</strong>
                {height > 1 && (
                  <small>{note.body.slice(0, 100) || t('还没有正文', 'No text yet')}</small>
                )}
              </span>
              <ArrowUpRight size={13} />
            </button>
          ))}
        </div>
      ) : (
        <button
          className="empty-note-button"
          onClick={() => navigateWorkspace({ kind: 'new-note' })}
        >
          <span>{t('留住一闪而过的想法。', 'Catch a passing thought.')}</span>
          <small>
            {t('写下第一篇便笺', 'Write your first note')}
            <ArrowUpRight size={12} />
          </small>
        </button>
      )}
    </section>
  );
}

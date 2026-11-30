import { useEffect, useRef, useState } from 'react';
import { Notebook, ArrowLeft } from '@phosphor-icons/react';
import { useTabvo, useT, repository, message } from '../../ui/store';
import { Empty } from '../../ui/primitives';
import { NoteDocument } from './NoteDocument';
import { navigateWorkspace } from '../../workspace/navigation';
import type { WorkspaceRoute } from '../../platform/workspace';
import type { Note } from '../../data/repository';

export function NotePage({ route }: { route: WorkspaceRoute }) {
  const { snapshot } = useTabvo();
  const t = useT();
  const creating = useRef<Promise<Note> | null>(null);
  const [created, setCreated] = useState<Note | null>(null);
  const [editId, setEditId] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    if (route.kind !== 'new-note') {
      creating.current = null;
      return;
    }
    let active = true;
    creating.current ??= repository.createNote({ title: t('未命名便笺', 'Untitled note') });
    void creating.current
      .then((note) => {
        if (!active) return;
        setCreated(note);
        setEditId(note.id);
        navigateWorkspace({ kind: 'note', noteId: note.id }, true);
      })
      .catch((reason) => {
        if (active) setError(message(reason));
      });
    return () => {
      active = false;
    };
  }, [route.kind, retry]);
  useEffect(() => {
    if (created && snapshot?.notes.some((note) => note.id === created.id)) setCreated(null);
  }, [snapshot, created]);
  const currentNoteId = route.kind === 'note' ? route.noteId : null;
  useEffect(() => {
    if (currentNoteId && editId && currentNoteId !== editId) setEditId(null);
  }, [currentNoteId, editId]);
  const back = () => navigateWorkspace({ kind: 'home' });
  if (route.kind === 'new-note')
    return (
      <div className="workspace-document">
        <Empty
          icon={<Notebook size={25} />}
          title={error || t('正在新建便笺…', 'Creating your note…')}
        />
        {error && (
          <div className="button-row">
            <button className="secondary" onClick={back}>
              {t('返回工作台', 'Back to workspace')}
            </button>
            <button
              className="primary"
              onClick={() => {
                creating.current = null;
                setError('');
                setRetry((value) => value + 1);
              }}
            >
              {t('重试', 'Retry')}
            </button>
          </div>
        )}
      </div>
    );
  if (route.kind !== 'note' || !snapshot) return null;
  const note =
    snapshot.notes.find((value) => value.id === route.noteId) ??
    (created?.id === route.noteId ? created : undefined);
  if (!note)
    return (
      <div className="workspace-document">
        <button
          className="text-button"
          aria-label={t('返回工作台', 'Back to workspace')}
          onClick={back}
        >
          <ArrowLeft size={14} />
          {t('工作台', 'Workspace')}
        </button>
        <Empty
          icon={<Notebook size={28} />}
          title={t('这篇便笺已不存在', 'This note is no longer available')}
        >
          {t(
            '便笺可能已被删除。其他内容仍保存在本机。',
            'The note may have been deleted. Your other content stays on this device.',
          )}
        </Empty>
      </div>
    );
  return <NoteDocument key={note.id} note={note} initialEditing={editId === note.id} back={back} />;
}

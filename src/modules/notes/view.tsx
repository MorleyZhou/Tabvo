import { useEffect, useRef, useState } from 'react';
import { ArrowLeft, ClockCounterClockwise, Notebook, Plus, Check } from '@phosphor-icons/react';
import { createReactView, type ViewProps } from '../../host/react-view';
import { useTabvo, useT, repository, notice, act, translate } from '../../ui/store';
import { Empty, Menu, Modal } from '../../ui/primitives';
import { saveNoteInBackground } from '../../platform/notes';
import type { Note } from '../../data/repository';

type Draft = Pick<Note, 'title' | 'body'>;
type Submission = { value: Draft; state: 'pending' | 'saved' | 'failed'; task: Promise<boolean> };
const sameDraft = (a: Draft, b: Draft) => a.title === b.title && a.body === b.body;
const normalizedDraft = (value: Draft): Draft => ({
  title: value.title.trim().slice(0, 500) || '未命名便笺',
  body: value.body,
});
// Preserve an unsuccessful draft across component navigation within this sidebar.
// Successful writes remove it; durable data belongs only in the encrypted vault.
const unsavedDrafts = new Map<string, Draft>();

function Notes({ params }: ViewProps) {
  const { snapshot } = useTabvo();
  const t = useT();
  const [selected, setSelected] = useState<string | null>(
    typeof params.noteId === 'string' ? params.noteId : null,
  );
  const [query, setQuery] = useState('');
  const creation = useRef(false);
  useEffect(() => {
    if (typeof params.noteId === 'string') setSelected(params.noteId);
    if (params.create && !creation.current) {
      creation.current = true;
      void repository
        .createNote({ title: t('未命名便笺', 'Untitled note') })
        .then((note) => setSelected(note.id))
        .catch(notice);
    }
  }, [params]);
  if (!snapshot) return null;
  const note = snapshot.notes.find((item) => item.id === selected);
  if (note) return <NoteEditor key={note.id} note={note} back={() => setSelected(null)} />;
  const notes = [...snapshot.notes]
    .sort((a, b) => b.updatedAt - a.updatedAt)
    .filter((item) => `${item.title} ${item.body}`.toLowerCase().includes(query.toLowerCase()));
  return (
    <div className="notes-view">
      <div className="section-line">
        <span className="muted">{t('全部便笺 · 全局', 'All notes · Global')}</span>
        <button
          className="icon-button"
          aria-label={t('新建便笺', 'New note')}
          onClick={() => {
            void repository
              .createNote({ title: t('未命名便笺', 'Untitled note') })
              .then((value) => setSelected(value.id))
              .catch(notice);
          }}
        >
          <Plus size={19} />
        </button>
      </div>
      <input
        className="notes-search"
        aria-label={t('搜索便笺', 'Search notes')}
        placeholder={t('搜索便笺', 'Search notes')}
        value={query}
        onChange={(event) => setQuery(event.target.value)}
      />
      {notes.length ? (
        <div className="note-list">
          {notes.map((item) => (
            <div className="note-list-row" key={item.id}>
              <button onClick={() => setSelected(item.id)}>
                <strong>{item.title}</strong>
                <span>{item.body.slice(0, 70) || t('写下第一个想法…', 'Your first thought…')}</span>
                <small>{new Date(item.updatedAt).toLocaleString()}</small>
              </button>
              <Menu
                label={t('管理便笺', 'Manage note')}
                actions={[
                  {
                    label: t('删除便笺与历史', 'Delete note and history'),
                    danger: true,
                    onSelect: () => {
                      if (
                        confirm(
                          t('删除这篇便笺及全部历史？', 'Delete this note and all its history?'),
                        )
                      )
                        act(
                          repository.deleteNote(item.id).then(() => {
                            unsavedDrafts.delete(item.id);
                          }),
                        );
                    },
                  },
                ]}
              />
            </div>
          ))}
        </div>
      ) : (
        <Empty
          icon={<Notebook size={28} weight="light" />}
          title={t('让想法有处安放', 'A place for your thoughts')}
        >
          {t('便笺在所有 Space 中共享，只存本机。', 'Shared across Spaces. Saved on this device.')}
        </Empty>
      )}
    </div>
  );
}
function NoteEditor({ note, back }: { note: Note; back: () => void }) {
  const { snapshot } = useTabvo();
  const t = useT();
  const [draft, setDraft] = useState<Draft>(
    () => unsavedDrafts.get(note.id) ?? { title: note.title, body: note.body },
  );
  const [status, setStatus] = useState<'saved' | 'saving' | 'error'>(() =>
    unsavedDrafts.has(note.id) ? 'saving' : 'saved',
  );
  const [history, setHistory] = useState(false);
  const [externalChange, setExternalChange] = useState(false);
  const latest = useRef(draft);
  const committed = useRef<Draft>({ title: note.title, body: note.body });
  const submission = useRef<Submission | null>(null);
  const sequence = useRef(0);
  const acknowledged = useRef(0);
  const ownWrites = useRef<Draft[]>([]);
  const alive = useRef(true);

  function dispatch(value: Draft): Promise<boolean> {
    const sent = { ...value };
    const serial = ++sequence.current;
    ownWrites.current.push(normalizedDraft(sent));
    ownWrites.current = ownWrites.current.slice(-24);
    if (alive.current) setStatus('saving');
    const write: Submission = { value: sent, state: 'pending', task: Promise.resolve(false) };
    // Send in this input event, never behind a page-owned promise queue or timer.
    // The background event retains the write after the sidebar document closes.
    let request: Promise<void>;
    try {
      request = saveNoteInBackground(note.id, sent);
    } catch (error) {
      request = Promise.reject(error);
    }
    write.task = request
      .then(() => {
        write.state = 'saved';
        if (serial > acknowledged.current) {
          acknowledged.current = serial;
          committed.current = sent;
        }
        const cached = unsavedDrafts.get(note.id);
        if (cached && sameDraft(cached, sent)) unsavedDrafts.delete(note.id);
        // An older acknowledgement must never mark a newer draft as saved.
        if (alive.current && serial === sequence.current && sameDraft(latest.current, sent))
          setStatus('saved');
        return true;
      })
      .catch((error) => {
        write.state = 'failed';
        if (alive.current && serial === sequence.current) {
          setStatus('error');
          notice(error);
        }
        return false;
      });
    submission.current = write;
    return write.task;
  }

  function save(): Promise<boolean> {
    const value = latest.current;
    const previous = submission.current;
    if (previous && sameDraft(previous.value, value) && previous.state !== 'failed')
      return previous.task;
    if (sameDraft(value, committed.current) && !unsavedDrafts.has(note.id))
      return Promise.resolve(true);
    return dispatch(value);
  }
  async function saveCurrent(): Promise<boolean> {
    const requested = latest.current;
    const saved = await save();
    // Keep editing if more input arrived while the button awaited its ack.
    return saved && sameDraft(requested, latest.current) && sameDraft(requested, committed.current);
  }
  const saveRef = useRef(save);
  saveRef.current = save;
  useEffect(() => {
    alive.current = true;
    // A failed draft kept through host navigation can be retried on reactivation.
    if (unsavedDrafts.has(note.id)) void saveRef.current();
    const flush = () => {
      void saveRef.current();
    };
    window.addEventListener('pagehide', flush);
    return () => {
      alive.current = false;
      window.removeEventListener('pagehide', flush);
    };
  }, []);

  useEffect(() => {
    const incoming = { title: note.title, body: note.body };
    // The vault trims titles. Keep the user's in-progress whitespace stable.
    if (sameDraft(incoming, normalizedDraft(latest.current))) return;
    const pending = submission.current?.state === 'pending';
    if (!pending && sameDraft(latest.current, committed.current) && !unsavedDrafts.has(note.id)) {
      // Another page changed this note while the editor was clean.
      latest.current = incoming;
      committed.current = incoming;
      submission.current = null;
      setDraft(incoming);
      setStatus('saved');
      setExternalChange(false);
    } else if (ownWrites.current.some((value) => sameDraft(value, incoming))) {
      // Ignore an intermediate snapshot from this editor while a newer write
      // is still pending. Clean editors above also accept external reversions.
      return;
    } else {
      // Preserve active input. Every accepted overwrite also keeps the previous
      // record in bounded history, so another page's text remains recoverable.
      setExternalChange(true);
    }
  }, [note.title, note.body, note.updatedAt]);

  function edit(next: Draft) {
    if (sameDraft(next, latest.current)) return;
    latest.current = next;
    unsavedDrafts.set(note.id, next);
    setDraft(next);
    void dispatch(next);
  }
  const versions =
    snapshot?.noteHistory
      .filter((item) => item.noteId === note.id)
      .sort((a, b) => b.createdAt - a.createdAt) ?? [];
  return (
    <div className="note-editor">
      <div className="note-editor-toolbar">
        <button
          className="text-button"
          onClick={() => {
            void saveCurrent().then((saved) => {
              if (saved) back();
            });
          }}
        >
          <ArrowLeft size={14} />
          {t('全部便笺', 'All notes')}
        </button>
        <button
          className="icon-button"
          aria-label={t('版本历史', 'Version history')}
          onClick={() => {
            void saveCurrent().then((saved) => {
              if (saved) setHistory(true);
            });
          }}
        >
          <ClockCounterClockwise size={18} />
        </button>
      </div>
      {externalChange && (
        <p className="hint" role="status">
          {t(
            '这篇便笺在其他页面有更新。当前输入已保留；已保存的旧正文可在版本历史查看。',
            'This note changed in another page. Your input is kept; previously saved text is available in version history.',
          )}
        </p>
      )}
      <input
        className="note-title"
        aria-label={t('便笺标题', 'Note title')}
        placeholder={t('未命名便笺', 'Untitled note')}
        value={draft.title}
        maxLength={500}
        onChange={(e) => edit({ ...latest.current, title: e.target.value })}
        onBlur={() => {
          void save();
        }}
      />
      <textarea
        className="note-body"
        aria-label={t('便笺正文', 'Note body')}
        placeholder={t('从一个想法开始…', 'Start with a thought…')}
        value={draft.body}
        onChange={(e) => edit({ ...latest.current, body: e.target.value })}
        onBlur={() => {
          void save();
        }}
        onKeyDown={(event) => {
          if ((event.metaKey || event.ctrlKey) && event.key === 's') {
            event.preventDefault();
            void save();
          }
        }}
      />
      <div className="note-status" role="status" data-save-status={status}>
        <span>
          {status === 'saved' ? (
            <>
              <Check size={12} />
              {t('已加密保存', 'Saved encrypted')}
            </>
          ) : status === 'saving' ? (
            t('保存中…', 'Saving…')
          ) : (
            t(
              '保存失败，正文仍在此处。请缩减内容或重试。',
              'Save failed. Your draft is kept here. Reduce the text or retry.',
            )
          )}
        </span>
        <button
          className="text-button"
          onClick={() => {
            void save();
          }}
        >
          {t('保存', 'Save')}
        </button>
      </div>
      <Modal
        open={history}
        onOpenChange={setHistory}
        title={t('版本历史', 'Version history')}
        description={t(
          '最多保留最近 20 版。恢复前会先保存当前正文。',
          'Keeps up to 20 versions. Your current text is saved before restoring.',
        )}
      >
        {!versions.length && (
          <p className="muted">
            {t('编辑后会在这里留下历史。', 'Versions appear here after editing.')}
          </p>
        )}
        <div className="history-list">
          {versions.map((version) => (
            <div className="history-item" key={version.id}>
              <strong>{version.title}</strong>
              <small>{new Date(version.createdAt).toLocaleString()}</small>
              <pre>{version.body || t('空正文', 'Empty note')}</pre>
              <button
                className="secondary"
                onClick={() => {
                  void saveCurrent()
                    .then(async (saved) => {
                      if (!saved) return;
                      const restored = await repository.restoreNoteHistory(note.id, version.id);
                      const value = { title: restored.title, body: restored.body };
                      latest.current = value;
                      committed.current = value;
                      submission.current = null;
                      ownWrites.current.push(value);
                      unsavedDrafts.delete(note.id);
                      setDraft(value);
                      setStatus('saved');
                      setHistory(false);
                      setExternalChange(false);
                    })
                    .catch(notice);
                }}
              >
                {t('恢复此版本', 'Restore this version')}
              </button>
            </div>
          ))}
        </div>
      </Modal>
    </div>
  );
}
export default createReactView(
  {
    id: 'notes',
    get title() {
      return translate('便笺', 'Notes');
    },
    icon: 'notebook',
  },
  Notes,
);

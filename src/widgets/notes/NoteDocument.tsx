import { Button } from '../../components/ui/button';
import { useEffect, useRef, useState } from 'react';
import { History, Pencil, Check } from 'lucide-react';
import { useTabvo, useT, repository, notice } from '../../ui/store';
import { Modal, Menu } from '../../ui/primitives';
import { saveNoteInBackground } from '../../platform/notes';
import type { Note } from '../../data/repository';
import { NoteContent } from './NoteContent';
import { noteContentText } from './content';
import './note-document.css';

type Draft = Pick<Note, 'title' | 'body'>;
type Submission = { value: Draft; state: 'pending' | 'saved' | 'failed'; task: Promise<boolean> };
const sameDraft = (a: Draft, b: Draft) => a.title === b.title && a.body === b.body;
const normalizedDraft = (value: Draft): Draft => ({
  title: value.title.trim().slice(0, 500) || '未命名便笺',
  body: value.body,
});
// Preserve an unsuccessful draft across component navigation within this workbench page.
// Successful writes remove it; durable data belongs only in the encrypted vault.
const unsavedDrafts = new Map<string, Draft>();

export function NoteDocument({
  note,
  back,
  initialEditing = false,
}: {
  note: Note;
  back: () => void;
  initialEditing?: boolean;
}) {
  const { snapshot } = useTabvo();
  const t = useT();
  const locale = snapshot?.settings.language === 'en' ? 'en-US' : 'zh-CN';
  const [draft, setDraft] = useState<Draft>(
    () => unsavedDrafts.get(note.id) ?? { title: note.title, body: note.body },
  );
  const [status, setStatus] = useState<'saved' | 'saving' | 'error'>(() =>
    unsavedDrafts.has(note.id) ? 'saving' : 'saved',
  );
  const [history, setHistory] = useState(false);
  const [editing, setEditing] = useState(initialEditing || unsavedDrafts.has(note.id));
  const [externalChange, setExternalChange] = useState(false);
  const [contentValid, setContentValid] = useState(true);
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
    // The background event retains the write after the workbench tab closes.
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
    if (!contentValid) return false;
    const requested = latest.current;
    const saved = await save();
    // Keep editing if more input arrived while the button awaited its ack.
    return saved && sameDraft(requested, latest.current) && sameDraft(requested, committed.current);
  }
  const saveRef = useRef(save);
  saveRef.current = save;
  useEffect(() => {
    alive.current = true;
    // A failed draft kept through workbench navigation can be retried on reactivation.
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
  const updatedAt = new Date(note.updatedAt);
  const updateDate =
    locale === 'zh-CN'
      ? `${updatedAt.getMonth() + 1} 月 ${updatedAt.getDate()} 日`
      : updatedAt.toLocaleDateString(locale, { month: 'long', day: 'numeric' });
  const updateTime = updatedAt.toLocaleTimeString('en-GB', {
    hour: '2-digit',
    minute: '2-digit',
  });
  return (
    <section
      className="workspace-document note-document"
      aria-label={t('便笺内容', 'Note document')}
    >
      <nav className="document-navigation" aria-label={t('便笺导航', 'Note navigation')}>
        <div className="document-actions">
          {editing ? (
            <>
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
                        void repository
                          .deleteNote(note.id)
                          .then(() => {
                            unsavedDrafts.delete(note.id);
                            back();
                          })
                          .catch(notice);
                    },
                  },
                ]}
              />
              <Button
                variant="ghost"
                size="icon-sm"
                className="icon-button"
                title={t('版本历史', 'Version history')}
                aria-label={t('版本历史', 'Version history')}
                onClick={() => {
                  void saveCurrent().then((saved) => {
                    if (saved) setHistory(true);
                  });
                }}
              >
                <History size={16} />
              </Button>
              <Button
                variant="outline"
                className="secondary"
                onClick={() => {
                  void saveCurrent().then((saved) => {
                    if (saved) setEditing(false);
                  });
                }}
              >
                <Check size={16} />
                {t('完成编辑', 'Done editing')}
              </Button>
            </>
          ) : (
            <Button variant="outline" className="secondary" onClick={() => setEditing(true)}>
              <Pencil size={16} />
              {t('编辑便笺', 'Edit note')}
            </Button>
          )}
        </div>
      </nav>
      <article
        className={`document-paper note-document-paper ${editing ? 'document-editing' : ''}`}
      >
        <header className="note-document-header">
          {editing ? (
            <input
              className="note-title"
              aria-label={t('便笺标题', 'Note title')}
              placeholder={t('未命名便笺', 'Untitled note')}
              value={draft.title}
              maxLength={500}
              autoFocus={initialEditing}
              onChange={(e) => edit({ ...latest.current, title: e.target.value })}
              onBlur={() => {
                void save();
              }}
            />
          ) : (
            <h1 className="note-reader-title">{normalizedDraft(draft).title}</h1>
          )}
          <p className="document-meta">
            <time dateTime={updatedAt.toISOString()}>
              {updateDate} · {updateTime} {t('更新', 'updated')}
            </time>
          </p>
        </header>
        {externalChange && (
          <p className="hint" role="status">
            {t(
              '这篇便笺在其他页面有更新。当前输入已保留；已保存的旧正文可在版本历史查看。',
              'This note changed in another page. Your input is kept; previously saved text is available in version history.',
            )}
          </p>
        )}
        <hr className="document-divider" />
        <NoteContent
          documentId={note.id}
          value={draft.body}
          editable={editing}
          onValidityChange={setContentValid}
          onChange={(body) => edit({ ...latest.current, body })}
          onSave={() => {
            void save();
          }}
        />
        {editing && (
          <div className="note-status" role="status" data-save-status={status}>
            {status !== 'saved' && (
              <span>
                {status === 'saving'
                  ? t('保存中…', 'Saving…')
                  : t(
                      '保存失败，正文仍在此处。请缩减内容或重试。',
                      'Save failed. Your draft is kept here. Reduce the text or retry.',
                    )}
              </span>
            )}
            <Button
              variant="ghost"
              className="text-button"
              onClick={() => {
                void save();
              }}
            >
              {t('保存', 'Save')}
            </Button>
          </div>
        )}
      </article>
      <Modal
        open={history}
        onOpenChange={setHistory}
        title={t('版本历史', 'Version history')}
        description={t(
          '最多保留最近 20 版。恢复前会先保存当前正文。',
          'Keeps up to 20 versions. Your current text is saved before restoring.',
        )}
        wide
      >
        <div className="notes-history">
          {versions.length ? (
            <>
              <p className="notes-history-summary">
                {t('已保存的版本', 'Saved versions')}
                <span>{versions.length}</span>
              </p>
              <ol
                className="notes-history-list"
                aria-label={t('便笺历史版本', 'Note versions')}
                tabIndex={0}
              >
                {versions.map((version) => {
                  const body = noteContentText(
                    version.body,
                    t('正文暂时无法读取', 'Content unavailable'),
                  ).trim();
                  const preview = body.length > 600 ? `${body.slice(0, 600)}…` : body;
                  return (
                    <li className="notes-history-item" key={version.id}>
                      <header className="notes-history-header">
                        <h3 title={version.title}>{version.title}</h3>
                        <time dateTime={new Date(version.createdAt).toISOString()}>
                          {new Date(version.createdAt).toLocaleString(locale)}
                        </time>
                      </header>
                      <div className="notes-history-preview" data-empty={!body || undefined}>
                        <pre>{preview || t('空正文', 'Empty note')}</pre>
                      </div>
                      <div className="notes-history-actions">
                        <Button
                          variant="outline"
                          size="sm"
                          type="button"
                          onClick={() => {
                            void saveCurrent()
                              .then(async (saved) => {
                                if (!saved) return;
                                const restored = await repository.restoreNoteHistory(
                                  note.id,
                                  version.id,
                                );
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
                        </Button>
                      </div>
                    </li>
                  );
                })}
              </ol>
            </>
          ) : (
            <div className="notes-history-empty">
              <p>{t('编辑后会在这里留下历史。', 'Versions appear here after editing.')}</p>
            </div>
          )}
        </div>
      </Modal>
    </section>
  );
}

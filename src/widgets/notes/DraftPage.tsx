import { useEffect, useId, useRef, useState } from 'react';
import { useForm } from '@tanstack/react-form';
import { Save } from 'lucide-react';
import { Button } from '../../components/ui/button';
import { Input } from '../../components/ui/input';
import { Label } from '../../components/ui/label';
import type { Note } from '../../data/types';
import { repository, useT } from '../../ui/store';
import { parseNotesConfig } from './config';
import { NoteContent } from './NoteContent';
import './note-document.css';

export function DraftPage({
  onCreated,
  sourceInstanceId,
}: {
  onCreated: (note: Note) => void;
  sourceInstanceId?: string;
}) {
  const t = useT();
  const id = useId();
  const pending = useRef(false);
  const alive = useRef(true);
  const lifecycle = useRef(0);
  useEffect(() => {
    alive.current = true;
    lifecycle.current += 1;
    return () => {
      alive.current = false;
      lifecycle.current += 1;
    };
  }, [sourceInstanceId]);
  const [error, setError] = useState('');
  const [contentValid, setContentValid] = useState(true);
  const form = useForm({
    defaultValues: { title: '', body: '' },
    onSubmit: async ({ value }) => {
      if (pending.current || !alive.current || !contentValid) return;
      const generation = lifecycle.current;
      const isCurrent = () => alive.current && lifecycle.current === generation;
      pending.current = true;
      setError('');
      let note: Note;
      try {
        note = await repository.createNote(
          { title: value.title.trim() || t('未命名便笺', 'Untitled note'), body: value.body },
          sourceInstanceId === undefined
            ? undefined
            : {
                instanceId: sourceInstanceId,
                updateConfig(current, noteId) {
                  const config = parseNotesConfig(current);
                  return parseNotesConfig({
                    noteIds: config.noteIds.length ? [...config.noteIds, noteId] : [],
                  });
                },
              },
        );
      } catch (reason) {
        if (isCurrent())
          setError(
            reason instanceof Error
              ? reason.message
              : t(
                  '保存失败，草稿仍在此处，请重试。',
                  'Save failed. Your draft is kept here. Try again.',
                ),
          );
        return;
      } finally {
        pending.current = false;
      }
      if (isCurrent()) onCreated(note);
    },
  });

  return (
    <section className="workspace-document note-document" aria-label={t('新建便笺', 'New note')}>
      <form onSubmit={(event) => event.preventDefault()} noValidate>
        <form.Subscribe selector={(state) => state.isSubmitting}>
          {(saving) => (
            <>
              <nav className="document-navigation" aria-label={t('便笺导航', 'Note navigation')}>
                <div className="document-actions">
                  <Button
                    type="button"
                    disabled={saving || !contentValid}
                    onClick={() => {
                      if (!pending.current && !form.state.isSubmitting) void form.handleSubmit();
                    }}
                  >
                    <Save size={16} />
                    {saving ? t('保存中…', 'Saving…') : t('保存', 'Save')}
                  </Button>
                </div>
              </nav>
              <article className="document-paper note-document-paper document-editing">
                <header className="note-document-header">
                  <form.Field
                    name="title"
                    validators={{
                      onChange: ({ value }) =>
                        value.length > 500
                          ? t('标题最多 500 个字符。', 'Use at most 500 characters for the title.')
                          : undefined,
                    }}
                  >
                    {(field) => (
                      <>
                        <Label className="sr-only" htmlFor={`${id}-title`}>
                          {t('便笺标题', 'Note title')}
                        </Label>
                        <Input
                          id={`${id}-title`}
                          className="note-title focus-visible:ring-0"
                          placeholder={t('未命名便笺', 'Untitled note')}
                          value={field.state.value}
                          maxLength={500}
                          autoFocus
                          disabled={saving}
                          onChange={(event) => field.handleChange(event.target.value)}
                          onBlur={field.handleBlur}
                          aria-invalid={field.state.meta.errors.length > 0}
                          aria-describedby={
                            field.state.meta.errors.length ? `${id}-title-error` : undefined
                          }
                        />
                        {!!field.state.meta.errors.length && (
                          <p
                            id={`${id}-title-error`}
                            className="text-destructive text-sm"
                            role="alert"
                          >
                            {field.state.meta.errors.join(' ')}
                          </p>
                        )}
                      </>
                    )}
                  </form.Field>
                </header>
                <hr className="document-divider" />
                <form.Field name="body">
                  {(field) => (
                    <NoteContent
                      documentId={id}
                      value={field.state.value}
                      editable
                      disabled={saving}
                      onValidityChange={setContentValid}
                      onChange={(body) => field.handleChange(body)}
                      onSave={() => {
                        if (!pending.current && !form.state.isSubmitting) void form.handleSubmit();
                      }}
                    />
                  )}
                </form.Field>
                <div
                  className="note-status"
                  data-save-status={error ? 'error' : saving ? 'saving' : undefined}
                  role={error ? 'alert' : 'status'}
                >
                  <span>
                    {error || (saving ? t('保存中…', 'Saving…') : t('尚未保存', 'Not saved'))}
                  </span>
                </div>
              </article>
            </>
          )}
        </form.Subscribe>
      </form>
    </section>
  );
}

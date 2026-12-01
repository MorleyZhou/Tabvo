import { useId, useState } from 'react';
import { useForm } from '@tanstack/react-form';
import { Button } from '../../components/ui/button';
import { Checkbox } from '../../components/ui/checkbox';
import { Label } from '../../components/ui/label';
import { RadioGroup, RadioGroupItem } from '../../components/ui/radio-group';
import type { WidgetSettingsProps } from '../../widget-system/contract';
import { useTabvo, useT } from '../../ui/store';
import { parseNotesConfig, selectNotes, type NotesConfig } from './config';
import './widget.css';

export function NotesSettings({ value, onSave, onCancel }: WidgetSettingsProps<NotesConfig>) {
  const { snapshot } = useTabvo();
  const t = useT();
  const groupId = useId();
  const [initial] = useState(() => ({
    mode: value.noteIds.length === 0 ? ('all' as const) : ('selected' as const),
    noteIds: [...value.noteIds],
  }));
  const [error, setError] = useState('');
  const notes = selectNotes(snapshot?.notes ?? [], { noteIds: [] });
  const form = useForm({
    defaultValues: initial,
    onSubmit: async ({ value }) => {
      setError('');
      try {
        await onSave(parseNotesConfig({ noteIds: value.mode === 'all' ? [] : value.noteIds }));
      } catch (reason) {
        setError(reason instanceof Error ? reason.message : String(reason));
      }
    },
  });
  return (
    <form
      className="notes-instance-settings"
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        if (!form.state.isSubmitting) void form.handleSubmit();
      }}
    >
      <form.Subscribe selector={(state) => [state.isSubmitting, state.values.mode] as const}>
        {([busy, mode]) => (
          <>
            <fieldset disabled={busy}>
              <legend>{t('显示哪些便笺', 'Notes to show')}</legend>
              <form.Field name="mode">
                {(field) => (
                  <RadioGroup
                    value={field.state.value}
                    disabled={busy}
                    onValueChange={(mode) =>
                      field.handleChange(mode === 'all' ? 'all' : 'selected')
                    }
                    onBlur={field.handleBlur}
                    aria-label={t('显示哪些便笺', 'Notes to show')}
                  >
                    <div className="notes-selection-option">
                      <RadioGroupItem value="all" id={`${groupId}-all`} />
                      <Label
                        className="min-w-0 flex-1 whitespace-normal break-words"
                        htmlFor={`${groupId}-all`}
                      >
                        {t('全部便笺', 'All notes')}
                      </Label>
                    </div>
                    <div className="notes-selection-option">
                      <RadioGroupItem value="selected" id={`${groupId}-selected`} />
                      <Label
                        className="min-w-0 flex-1 whitespace-normal break-words"
                        htmlFor={`${groupId}-selected`}
                      >
                        {t('指定便笺', 'Selected notes')}
                      </Label>
                    </div>
                  </RadioGroup>
                )}
              </form.Field>
              <form.Field
                name="noteIds"
                validators={{
                  onChangeListenTo: ['mode'],
                  onChange: ({ value, fieldApi }) =>
                    fieldApi.form.getFieldValue('mode') !== 'selected'
                      ? undefined
                      : value.length === 0
                        ? t('请选择至少一篇便笺。', 'Choose at least one note.')
                        : value.length > 1_000
                          ? t('最多选择 1000 篇便笺。', 'Select at most 1000 notes.')
                          : undefined,
                }}
              >
                {(field) => {
                  const missing = field.state.value.filter(
                    (id) => !notes.some((note) => note.id === id),
                  );
                  const toggle = (id: string, checked: boolean) =>
                    field.handleChange(
                      checked
                        ? [...new Set([...field.state.value, id])]
                        : field.state.value.filter((value) => value !== id),
                    );
                  return (
                    <>
                      {mode === 'selected' && (
                        <div
                          className="notes-selection-list"
                          role="group"
                          aria-label={t('指定便笺', 'Selected notes')}
                          aria-describedby={
                            field.state.meta.errors.length
                              ? `${groupId}-selection-error`
                              : undefined
                          }
                        >
                          {notes.map((note) => (
                            <div className="notes-selection-option" key={note.id}>
                              <Checkbox
                                id={`${groupId}-${note.id}`}
                                disabled={busy}
                                checked={field.state.value.includes(note.id)}
                                onBlur={field.handleBlur}
                                onCheckedChange={(checked) => toggle(note.id, checked === true)}
                              />
                              <Label
                                className="min-w-0 flex-1 whitespace-normal break-words"
                                htmlFor={`${groupId}-${note.id}`}
                              >
                                {note.title}
                              </Label>
                            </div>
                          ))}
                          {missing.map((id) => (
                            <div
                              className="notes-selection-option notes-selection-missing"
                              key={id}
                            >
                              <Checkbox
                                id={`${groupId}-${id}`}
                                disabled={busy}
                                checked
                                onBlur={field.handleBlur}
                                onCheckedChange={(checked) => toggle(id, checked === true)}
                              />
                              <Label
                                className="min-w-0 flex-1 whitespace-normal break-words"
                                htmlFor={`${groupId}-${id}`}
                              >
                                {t('已删除的便笺', 'Deleted note')}
                              </Label>
                            </div>
                          ))}
                          {!notes.length && !missing.length && (
                            <p className="muted">{t('还没有便笺。', 'No notes yet.')}</p>
                          )}
                        </div>
                      )}
                      {!!field.state.meta.errors.length && (
                        <p id={`${groupId}-selection-error`} role="alert">
                          {field.state.meta.errors.join(' ')}
                        </p>
                      )}
                    </>
                  );
                }}
              </form.Field>
            </fieldset>
            <p className="hint">
              {t(
                '卡片和侧栏列表会显示相同范围的便笺。',
                'The card and sidebar list show the same selection of notes.',
              )}
            </p>
            {error && <p role="alert">{error}</p>}
            <div className="dialog-actions">
              <Button variant="outline" type="button" onClick={onCancel} disabled={busy}>
                {t('取消', 'Cancel')}
              </Button>
              <Button type="submit" disabled={busy}>
                {busy ? t('保存中…', 'Saving…') : t('保存', 'Save')}
              </Button>
            </div>
          </>
        )}
      </form.Subscribe>
    </form>
  );
}

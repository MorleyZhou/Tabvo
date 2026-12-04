import { useId, useState } from 'react';
import { useForm } from '@tanstack/react-form';
import { Button } from '../../components/ui/button';
import { Label } from '../../components/ui/label';
import { NativeSelect, NativeSelectOption } from '../../components/ui/native-select';
import type { WidgetSettingsProps } from '../../widget-system/contract';
import { useTabvo, useT } from '../../ui/store';
import {
  effectiveTodoView,
  parseTodosConfig,
  TODO_VIEWS,
  TODO_SORTS,
  type TodosConfig,
  type TodoView,
  type TodoSort,
} from './config';
import { todoViewTitle } from './selection';
import './styles.css';
export function TodoSettings({ value, onSave, onCancel }: WidgetSettingsProps<TodosConfig>) {
  const { snapshot } = useTabvo(),
    t = useT(),
    id = useId();
  const language = snapshot?.settings.language ?? 'zh-CN';
  const [initial] = useState(() => ({
    listId: value.listId ?? '',
    view: effectiveTodoView(value),
    sort: value.sort ?? 'due-date',
  }));
  const [error, setError] = useState('');
  const form = useForm({
    defaultValues: initial,
    onSubmit: async ({ value }) => {
      setError('');
      try {
        await onSave(
          parseTodosConfig({
            listId: value.listId || null,
            view: value.view,
            sort: value.sort,
            filter: value.view === 'completed' ? 'completed' : 'active',
          }),
        );
      } catch (reason) {
        setError(reason instanceof Error ? reason.message : String(reason));
      }
    },
  });
  return (
    <form
      className="todos-settings"
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        if (!form.state.isSubmitting) void form.handleSubmit();
      }}
    >
      <form.Subscribe selector={(state) => [state.isSubmitting, state.values.view] as const}>
        {([busy, view]) => (
          <>
            <form.Field name="view">
              {(field) => (
                <div className="field">
                  <Label htmlFor={`${id}-view`}>{t('默认视图', 'Default view')}</Label>
                  <NativeSelect
                    className="w-full"
                    id={`${id}-view`}
                    value={field.state.value}
                    disabled={busy}
                    onChange={(event) => field.handleChange(event.target.value as TodoView)}
                  >
                    {TODO_VIEWS.map((name) => (
                      <NativeSelectOption value={name} key={name}>
                        {todoViewTitle(name, language)}
                      </NativeSelectOption>
                    ))}
                  </NativeSelect>
                </div>
              )}
            </form.Field>
            <details className="todos-detail-options" open={view === 'list' || undefined}>
              <summary>{t('清单范围与排序', 'List scope & sorting')}</summary>
              <form.Field
                name="listId"
                validators={{
                  onChangeListenTo: ['view'],
                  onChange: ({ value, fieldApi }) =>
                    (fieldApi.form.getFieldValue('view') === 'list' && !value) ||
                    (value && !snapshot?.todoLists.some((list) => list.id === value))
                      ? t('请选择有效清单。', 'Choose an available list.')
                      : undefined,
                }}
              >
                {(field) => (
                  <div className="field">
                    <Label htmlFor={`${id}-list`}>{t('限定清单', 'Limit to list')}</Label>
                    <NativeSelect
                      className="w-full"
                      id={`${id}-list`}
                      value={field.state.value}
                      disabled={busy}
                      onChange={(event) => field.handleChange(event.target.value)}
                    >
                      <NativeSelectOption value="">{t('全部清单', 'All lists')}</NativeSelectOption>
                      {field.state.value &&
                        !snapshot?.todoLists.some((list) => list.id === field.state.value) && (
                          <NativeSelectOption value={field.state.value} disabled>
                            {t('已删除清单', 'Deleted list')}
                          </NativeSelectOption>
                        )}
                      {snapshot?.todoLists.map((list) => (
                        <NativeSelectOption value={list.id} key={list.id}>
                          {list.title}
                        </NativeSelectOption>
                      ))}
                    </NativeSelect>
                    {!!field.state.meta.errors.length && (
                      <p className="todos-error" role="alert">
                        {field.state.meta.errors.join(' ')}
                      </p>
                    )}
                  </div>
                )}
              </form.Field>
              <form.Field name="sort">
                {(field) => (
                  <div className="field">
                    <Label htmlFor={`${id}-sort`}>{t('排序', 'Sort')}</Label>
                    <NativeSelect
                      className="w-full"
                      id={`${id}-sort`}
                      value={field.state.value}
                      disabled={busy}
                      onChange={(event) => field.handleChange(event.target.value as TodoSort)}
                    >
                      {TODO_SORTS.map((sort) => (
                        <NativeSelectOption value={sort} key={sort}>
                          {sort === 'due-date'
                            ? t('截止日期', 'Due date')
                            : sort === 'created'
                              ? t('新建时间', 'Newest first')
                              : sort === 'title'
                                ? t('名称', 'Title')
                                : t('重要优先', 'Important first')}
                        </NativeSelectOption>
                      ))}
                    </NativeSelect>
                  </div>
                )}
              </form.Field>
            </details>
            <p className="todos-empty">
              {t(
                '我的一天只包含你明确加入今天的任务，截止日期不会自动加入。',
                'My Day only contains tasks you explicitly add for today, independently of due dates.',
              )}
            </p>
            {error && (
              <p className="todos-error" role="alert">
                {error}
              </p>
            )}
            <div className="dialog-actions">
              <Button type="button" variant="outline" disabled={busy} onClick={onCancel}>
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

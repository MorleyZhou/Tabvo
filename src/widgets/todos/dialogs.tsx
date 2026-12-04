import { useEffect, useId, useRef, useState } from 'react';
import { Button } from '../../components/ui/button';
import { Input } from '../../components/ui/input';
import { Label } from '../../components/ui/label';
import { Modal } from '../../ui/primitives';
import { repository, useT } from '../../ui/store';
import type { TodoList } from '../../data/types';
export type DeleteTarget = { kind: 'list' | 'task'; id: string; title: string };
export function ListForm({
  list,
  open,
  close,
  complete,
  saved,
}: {
  list: TodoList | null;
  open: boolean;
  close: () => void;
  complete: (open: boolean) => void;
  saved: (list: TodoList) => void;
}) {
  const t = useT();
  const id = useId();
  const [title, setTitle] = useState(list?.title ?? '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const pending = useRef(false);
  return (
    <Modal
      open={open}
      onOpenChange={(next) => {
        if (!next && !pending.current) close();
      }}
      onOpenChangeComplete={complete}
      title={list ? t('重命名清单', 'Rename list') : t('新建清单', 'New list')}
    >
      <form
        className="todos-task-form"
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          if (!open || pending.current) return;
          if (!title.trim() || title.trim().length > 80) {
            setError(
              t('请输入 1–80 个字符的清单名称。', 'Enter a list name with 1–80 characters.'),
            );
            return;
          }
          pending.current = true;
          setBusy(true);
          setError('');
          void (
            list
              ? repository.updateTodoList(list.id, title.trim())
              : repository.createTodoList(title.trim())
          )
            .then((result) => {
              saved(result);
              close();
            })
            .catch((reason) => setError(reason instanceof Error ? reason.message : String(reason)))
            .finally(() => {
              pending.current = false;
              setBusy(false);
            });
        }}
      >
        <div className="field">
          <Label htmlFor={id}>{t('清单名称', 'List name')}</Label>
          <Input
            id={id}
            value={title}
            maxLength={80}
            autoFocus
            disabled={busy}
            onChange={(event) => setTitle(event.target.value)}
          />
        </div>
        {error && (
          <p className="todos-error" role="alert">
            {error}
          </p>
        )}
        <div className="dialog-actions">
          <Button type="button" variant="outline" disabled={busy} onClick={close}>
            {t('取消', 'Cancel')}
          </Button>
          <Button type="submit" disabled={busy || !title.trim()}>
            {busy ? t('保存中…', 'Saving…') : t('保存', 'Save')}
          </Button>
        </div>
      </form>
    </Modal>
  );
}

export function DeleteDialog({
  target,
  open,
  close,
  complete,
  deleted,
}: {
  target: DeleteTarget;
  open: boolean;
  close: () => void;
  complete: (open: boolean) => void;
  deleted: () => void;
}) {
  const t = useT();
  const pending = useRef(false);
  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  return (
    <Modal
      open={open}
      onOpenChange={(next) => {
        if (!next && !pending.current) close();
      }}
      onOpenChangeComplete={complete}
      title={t(`删除「${target.title}」？`, `Delete “${target.title}”?`)}
      description={
        target.kind === 'list'
          ? t('此清单及其中全部任务都会被删除。', 'This list and all its tasks will be deleted.')
          : t('删除后无法恢复此任务。', 'This task cannot be restored after deletion.')
      }
    >
      {error && (
        <p className="todos-error" role="alert">
          {error}
        </p>
      )}
      <div className="dialog-actions">
        <Button type="button" variant="outline" disabled={busy} onClick={close}>
          {t('取消', 'Cancel')}
        </Button>
        <Button
          type="button"
          variant="destructive"
          disabled={busy}
          onClick={() => {
            if (!open || pending.current) return;
            pending.current = true;
            setBusy(true);
            setError('');
            void (
              target.kind === 'list'
                ? repository.deleteTodoList(target.id)
                : repository.deleteTodoTask(target.id)
            )
              .then(() => {
                if (alive.current) {
                  deleted();
                  close();
                }
              })
              .catch((reason) =>
                setError(reason instanceof Error ? reason.message : String(reason)),
              )
              .finally(() => {
                pending.current = false;
                setBusy(false);
              });
          }}
        >
          {busy ? t('删除中…', 'Deleting…') : t('删除', 'Delete')}
        </Button>
      </div>
    </Modal>
  );
}

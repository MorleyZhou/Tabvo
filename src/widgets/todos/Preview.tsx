import { ListChecks } from 'lucide-react';
import type { WidgetPreviewProps } from '../../widget-system/contract';
import { effectiveTodoView, type TodosConfig } from './config';
import { todoViewTitle } from './selection';
import './styles.css';
export function TodoPreview({ instance, size, language }: WidgetPreviewProps<TodosConfig>) {
  const chinese = language === 'zh-CN';
  const compact = size.id === 'compact';
  if (compact) {
    return (
      <div
        className="todos-card todos-today-summary todos-preview"
        data-size={size.id}
        aria-hidden="true"
      >
        <span>{chinese ? '今日待办' : 'Today’s tasks'}</span>
        <strong>3</strong>
      </div>
    );
  }
  return (
    <div className="todos-card todos-preview" data-size={size.id} aria-hidden="true">
      <header className="todos-card-heading">
        <ListChecks size={14} aria-hidden="true" />
        <strong>{chinese ? '待办清单' : 'To-do lists'}</strong>
        {size.id !== '1x1' && <span>3</span>}
      </header>
      <small className="todos-card-scope">
        {todoViewTitle(effectiveTodoView(instance.config), language)}
      </small>
      {size.id === '1x1' ? (
        <div className="todos-summary-count">
          <strong>3</strong>
          <span>{chinese ? '未完成待办' : 'open tasks'}</span>
        </div>
      ) : (
        <>
          <div className="todos-preview-task">
            <span>○</span>
            <span>{chinese ? '整理今天的计划' : 'Plan the day'}</span>
            <span>☆</span>
          </div>
          <div className="todos-preview-task">
            <span>○</span>
            <span>{chinese ? '完成一个小目标' : 'Finish one small goal'}</span>
          </div>
          {size.id === '2x2' && (
            <p className="todos-empty">
              {chinese ? '在侧栏切换视图与清单。' : 'Switch views and lists in the sidebar.'}
            </p>
          )}
        </>
      )}
    </div>
  );
}

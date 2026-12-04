import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { TodoRow } from '../src/widgets/todos/shared';
import { TodoPreview } from '../src/widgets/todos/Preview';
import { todosConfig, todosSizes } from '../src/widgets/todos/config';
describe('compact todo content safety', () => {
  it('keeps title text escaped and distinguishes explicit My Day from a deadline', () => {
    const html = renderToStaticMarkup(
      createElement(TodoRow, {
        task: {
          id: 'task',
          title: '<img src=x onerror=alert(1)>',
          completed: false,
          dueDate: '2026-12-04',
          myDayDate: '2026-12-05',
          important: true,
          stepCount: 3,
          completedStepCount: 1,
        },
        language: 'en',
        today: '2026-12-04',
        open: () => {},
        reportError: () => {},
      }),
    );
    expect(html).toContain('&lt;img src=x onerror=alert(1)&gt;');
    expect(html).not.toContain('<img');
    expect(html).not.toContain('My Day');
    expect(html).toContain('1/3');
    expect(html).toContain('aria-pressed="true"');
  });
  it.each(todosSizes)(
    'renders a static, noninteractive $id preview without reading private tasks',
    (size) => {
      const html = renderToStaticMarkup(
        createElement(TodoPreview, {
          size,
          language: 'en',
          instance: {
            instanceId: 'preview',
            componentType: 'todos',
            sizeId: size.id,
            configVersion: 1,
            revision: 0,
            config: todosConfig.createDefault(),
          },
        }),
      );
      if (size.id === 'compact') {
        expect(html).toContain('Today’s tasks');
        expect(html).toContain('<strong>3</strong>');
        expect(html).not.toContain('Plan');
        expect(html).not.toContain('My Day');
      } else {
        expect(html).toContain('My Day');
        expect(html).toContain('To-do lists');
      }
      expect(html).not.toMatch(/<(button|input|select|textarea|a)\b/);
    },
  );
});

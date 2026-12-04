import { createElement, type ReactElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { WidgetHostContext, WidgetInstance } from '../src/widget-system/contract';
import type { NotesConfig } from '../src/widgets/notes/config';
import { NotesWidget } from '../src/widgets/notes/Widget';
import { NotesPreview } from '../src/widgets/notes/Preview';
import { openWorkspaceNoteFromWidget } from '../src/widgets/notes/navigation';

vi.mock('../src/ui/store', () => ({
  useTabvo: () => ({
    snapshot: {
      notes: [{ id: 'latest', title: 'Private title', body: 'Private body', updatedAt: 1 }],
    },
  }),
  useT: () => (_zh: string, en: string) => en,
}));
vi.mock('../src/widgets/notes/navigation', () => ({
  openWorkspaceNoteFromWidget: vi.fn(async () => {}),
}));

const instance: WidgetInstance<NotesConfig> = {
  instanceId: 'selected-notes',
  componentType: 'notes',
  sizeId: 'compact',
  configVersion: 1,
  revision: 0,
  config: { noteIds: ['latest'] },
};
const size = { id: 'compact', columns: 1, rows: 1 };
function context(signal = new AbortController().signal): WidgetHostContext<NotesConfig> {
  return {
    language: 'en',
    editing: false,
    visibility: 'active',
    signal,
    updateConfig: async () => {},
    requestSize: async () => {},
    openSidebar: async () => {},
    reportError: vi.fn(),
  };
}
function launcher(ctx: WidgetHostContext<NotesConfig>) {
  return NotesWidget({ instance, size, ctx }) as ReactElement<{
    disabled: boolean;
    onClick: () => void;
  }>;
}

beforeEach(() => vi.clearAllMocks());

describe('compact notes entry', () => {
  it('opens the unsaved home draft with the source instance instead of the latest selected record', () => {
    const entry = launcher(context());
    entry.props.onClick();
    expect(openWorkspaceNoteFromWidget).toHaveBeenCalledExactlyOnceWith('selected-notes');
  });

  it('blocks edit, suspended and aborted entries, including abort after the render', () => {
    const aborted = new AbortController();
    aborted.abort();
    const contexts = [
      { ...context(), editing: true },
      { ...context(), visibility: 'suspended' as const },
      context(aborted.signal),
    ];
    for (const ctx of contexts) {
      const entry = launcher(ctx);
      expect(entry.props.disabled).toBe(true);
      entry.props.onClick();
    }
    const pending = new AbortController();
    const entry = launcher(context(pending.signal));
    pending.abort();
    entry.props.onClick();
    expect(openWorkspaceNoteFromWidget).not.toHaveBeenCalled();
  });

  it('has a static preview without business note content or an interactive entry', () => {
    const html = renderToStaticMarkup(
      createElement(NotesPreview, { instance, size, language: 'en' }),
    );
    expect(html).toContain('Notes');
    expect(html).not.toContain('Private');
    expect(html).not.toMatch(/<(button|input|a)\b/);
    expect(openWorkspaceNoteFromWidget).not.toHaveBeenCalled();
  });
});

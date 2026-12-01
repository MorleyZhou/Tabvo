import { beforeEach, describe, expect, it, vi } from 'vitest';
import { notesProjection } from '../src/widgets/notes/projection';

const mock = vi.hoisted(() => ({ readSnapshot: vi.fn(), subscribe: vi.fn() }));
vi.mock('../src/data', () => ({ repository: mock }));

beforeEach(() => vi.resetAllMocks());

describe('notes list projection', () => {
  it('returns only the selected current list fields, never note bodies', async () => {
    mock.readSnapshot.mockResolvedValue({
      notes: [
        { id: 'first', title: 'First', body: 'private first body', updatedAt: 1 },
        { id: 'second', title: 'Second', body: 'private second body', updatedAt: 2 },
      ],
    });
    const result = await notesProjection.read(
      { noteIds: ['second'] },
      new AbortController().signal,
    );
    expect(result.items).toEqual([{ id: 'second', title: 'Second', updatedAt: 2 }]);
    expect(result.revision).toBeGreaterThan(0);
  });

  it('rejects a disposed read before starting storage access', async () => {
    const controller = new AbortController();
    controller.abort();
    await expect(notesProjection.read({ noteIds: [] }, controller.signal)).rejects.toThrow();
    expect(mock.readSnapshot).not.toHaveBeenCalled();
  });

  it('does not return stale data after its scope was disposed during a read', async () => {
    const controller = new AbortController();
    let complete!: (value: unknown) => void;
    mock.readSnapshot.mockReturnValue(
      new Promise((resolve) => {
        complete = resolve;
      }),
    );
    const pending = notesProjection.read({ noteIds: [] }, controller.signal);
    controller.abort();
    complete({ notes: [] });
    await expect(pending).rejects.toThrow();
  });

  it('returns the business subscription cleanup to its owner', () => {
    const stop = vi.fn();
    const changed = vi.fn();
    mock.subscribe.mockReturnValue(stop);
    const unsubscribe = notesProjection.subscribe({ noteIds: [] }, changed);
    expect(mock.subscribe).toHaveBeenCalledWith(changed);
    unsubscribe();
    expect(stop).toHaveBeenCalledOnce();
  });
});

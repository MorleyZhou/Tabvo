import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  createNoteSaveHandler,
  parseNoteSaveRequest,
  saveNoteInBackground,
  type NoteSaveRequest,
} from '../src/platform/notes';

const mock = vi.hoisted(() => ({ sendMessage: vi.fn() }));
vi.mock('wxt/browser', () => ({ browser: { runtime: { sendMessage: mock.sendMessage } } }));

const sender = { id: 'tabvo', url: 'chrome-extension://tabvo/sidepanel.html' };
const request = (id: string, body = id): NoteSaveRequest => ({
  type: 'tabvo:note-save',
  requestId: id,
  noteId: 'note-1',
  patch: { title: 'Idea', body },
});

beforeEach(() => {
  vi.clearAllMocks();
});

describe('background-owned note persistence', () => {
  it('dispatches the edit synchronously and resolves only its matching acknowledgement', async () => {
    mock.sendMessage.mockImplementation(async (value: NoteSaveRequest) => ({
      ok: true,
      requestId: value.requestId,
    }));
    const pending = saveNoteInBackground('note-1', { title: 'Idea', body: 'A closing editor' });
    expect(mock.sendMessage).toHaveBeenCalledOnce();
    expect(mock.sendMessage.mock.calls[0]![0]).toMatchObject({
      type: 'tabvo:note-save',
      noteId: 'note-1',
      patch: { title: 'Idea', body: 'A closing editor' },
    });
    await pending;
  });

  it('reports a missing acknowledgement rather than claiming the draft was saved', async () => {
    mock.sendMessage.mockResolvedValue({ ok: true, requestId: 'some-other-request' });
    await expect(saveNoteInBackground('note-1', { body: 'Draft' })).rejects.toThrow('保存确认');
  });

  it('validates bounded, explicit title/body messages before dispatch', async () => {
    expect(() =>
      parseNoteSaveRequest({ ...request('one'), patch: { body: 'draft', execute: 'alert(1)' } }),
    ).toThrow('Invalid');
    await expect(saveNoteInBackground('note-1', { body: '文'.repeat(300_000) })).rejects.toThrow(
      '768 KiB',
    );
    expect(mock.sendMessage).not.toHaveBeenCalled();
  });

  it('keeps each event open and serializes accepted edits before sending success', async () => {
    let finishFirst!: () => void;
    const firstWrite = new Promise<void>((resolve) => {
      finishFirst = resolve;
    });
    const write = vi.fn().mockReturnValueOnce(firstWrite).mockResolvedValue(undefined);
    const handler = createNoteSaveHandler(write, 'tabvo', 'chrome-extension://tabvo/');
    const firstReply = vi.fn();
    const secondReply = vi.fn();
    expect(handler(request('one'), sender, firstReply)).toBe(true);
    expect(handler(request('two'), sender, secondReply)).toBe(true);
    await vi.waitFor(() => expect(write).toHaveBeenCalledTimes(1));
    expect(firstReply).not.toHaveBeenCalled();
    expect(secondReply).not.toHaveBeenCalled();
    finishFirst();
    await vi.waitFor(() =>
      expect(secondReply).toHaveBeenCalledWith({ ok: true, requestId: 'two' }),
    );
    expect(write.mock.calls.map(([, patch]) => patch.body)).toEqual(['one', 'two']);
    expect(firstReply).toHaveBeenCalledWith({ ok: true, requestId: 'one' });
  });

  it('finishes persistence even when the sending editor has already disappeared', async () => {
    const write = vi.fn().mockResolvedValue(undefined);
    const handler = createNoteSaveHandler(write, 'tabvo', 'chrome-extension://tabvo/');
    const disconnectedReply = vi.fn(() => {
      throw new Error('Message port closed');
    });
    handler(request('closed'), sender, disconnectedReply);
    await vi.waitFor(() => expect(disconnectedReply).toHaveBeenCalledOnce());
    expect(write).toHaveBeenCalledWith('note-1', { title: 'Idea', body: 'closed' });
    const reply = vi.fn();
    handler(request('next'), sender, reply);
    await vi.waitFor(() => expect(reply).toHaveBeenCalledWith({ ok: true, requestId: 'next' }));
  });

  it('reports a failed write and keeps the next edit eligible for saving', async () => {
    const write = vi
      .fn()
      .mockRejectedValueOnce(new Error('Disk full'))
      .mockResolvedValue(undefined);
    const handler = createNoteSaveHandler(write, 'tabvo', 'chrome-extension://tabvo/');
    const failed = vi.fn();
    const next = vi.fn();
    handler(request('failed'), sender, failed);
    handler(request('next'), sender, next);
    await vi.waitFor(() => expect(next).toHaveBeenCalledWith({ ok: true, requestId: 'next' }));
    expect(failed).toHaveBeenCalledWith({ ok: false, requestId: 'failed', error: 'Disk full' });
  });

  it('ignores unrelated events and rejects note writes outside Tabvo pages', () => {
    const write = vi.fn();
    const reply = vi.fn();
    const handler = createNoteSaveHandler(write, 'tabvo', 'chrome-extension://tabvo/');
    expect(handler({ type: 'other' }, sender, reply)).toBeUndefined();
    expect(reply).not.toHaveBeenCalled();
    handler(request('foreign'), { id: 'tabvo', url: 'https://example.com' }, reply);
    expect(reply).toHaveBeenCalledWith(expect.objectContaining({ ok: false }));
    expect(write).not.toHaveBeenCalled();
  });
});

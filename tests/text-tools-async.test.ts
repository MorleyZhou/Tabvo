import { describe, expect, it, vi } from 'vitest';
import {
  copyTextToClipboard,
  readUtf8TextFile,
  TextToolSession,
} from '../src/widgets/text-tools/async';
import { MAX_TEXT_BYTES } from '../src/widgets/text-tools/helpers';

const bytes = (text: string) => new TextEncoder().encode(text).buffer;
describe('local file and clipboard boundaries', () => {
  it('reads UTF-8 text and strips the file BOM without accepting replacement-decoded bytes', async () => {
    const buffer = bytes('\uFEFF你好🌍\n');
    expect(
      await readUtf8TextFile({ size: buffer.byteLength, arrayBuffer: async () => buffer }),
    ).toBe('你好🌍\n');
    await expect(
      readUtf8TextFile({ size: 1, arrayBuffer: async () => new Uint8Array([255]).buffer }),
    ).rejects.toMatchObject({ code: 'UTF8' });
  });
  it('rejects oversized files before reading and also checks the actual buffer size', async () => {
    const read = vi.fn(async () => bytes('unchanged'));
    await expect(
      readUtf8TextFile({ size: MAX_TEXT_BYTES + 1, arrayBuffer: read }),
    ).rejects.toMatchObject({ code: 'FILE_LIMIT' });
    expect(read).not.toHaveBeenCalled();
    await expect(
      readUtf8TextFile({ size: 0, arrayBuffer: async () => new ArrayBuffer(MAX_TEXT_BYTES + 1) }),
    ).rejects.toMatchObject({ code: 'FILE_LIMIT' });
  });
  it('propagates file failures without manufacturing an empty replacement input', async () => {
    await expect(
      readUtf8TextFile({
        size: 10,
        arrayBuffer: async () => {
          throw new Error('Read denied');
        },
      }),
    ).rejects.toThrow('Read denied');
  });
  it('keeps edits when an earlier file read completes late', async () => {
    const session = new TextToolSession(),
      ticket = session.begin();
    let resolve!: (buffer: ArrayBuffer) => void;
    let input = 'original';
    const pending = readUtf8TextFile({
      size: 4,
      arrayBuffer: () =>
        new Promise((done) => {
          resolve = done;
        }),
    }).then((text) => {
      if (session.isCurrent(ticket)) input = text;
    });
    session.invalidate();
    input = 'edited';
    resolve(bytes('late'));
    await pending;
    expect(input).toBe('edited');
  });
  it('keeps a newer operation and ignores completions after tool changes or page disposal', async () => {
    const session = new TextToolSession();
    const old = session.begin(),
      latest = session.begin();
    expect(session.isCurrent(old)).toBe(false);
    expect(session.isCurrent(latest)).toBe(true);
    session.invalidate();
    expect(session.isCurrent(latest)).toBe(false);
    const copying = session.begin();
    let done!: () => void;
    let feedback = '';
    const pending = copyTextToClipboard(
      'private result',
      () =>
        new Promise((resolve) => {
          done = resolve;
        }),
    ).then(() => {
      if (session.isCurrent(copying)) feedback = 'copied';
    });
    session.dispose();
    done();
    await pending;
    expect(feedback).toBe('');
    expect(session.isCurrent(session.begin())).toBe(false);
  });
  it('reports clipboard refusal and passes only the explicitly copied result to the writer', async () => {
    const write = vi.fn(async (_text: string) => {});
    await copyTextToClipboard('chosen result', write);
    expect(write).toHaveBeenCalledWith('chosen result');
    await expect(
      copyTextToClipboard('result', async () => {
        throw new DOMException('Denied', 'NotAllowedError');
      }),
    ).rejects.toMatchObject({ code: 'CLIPBOARD' });
  });
});

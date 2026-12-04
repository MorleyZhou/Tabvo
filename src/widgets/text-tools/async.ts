import { ensureTextLimit, MAX_TEXT_BYTES, TextToolError } from './helpers';

/** One page lifetime; input edits, clears and tool switches invalidate all older completions. */
export class TextToolSession {
  private version = 0;
  private alive = true;
  begin(): number {
    this.version += 1;
    return this.version;
  }
  invalidate(): void {
    this.version += 1;
  }
  isCurrent(ticket: number): boolean {
    return this.alive && ticket === this.version;
  }
  dispose(): void {
    this.alive = false;
    this.invalidate();
  }
}

export async function readUtf8TextFile(file: Pick<File, 'size' | 'arrayBuffer'>): Promise<string> {
  if (file.size > MAX_TEXT_BYTES)
    throw new TextToolError('FILE_LIMIT', 'Choose a UTF-8 file no larger than 256 KiB.');
  const buffer = await file.arrayBuffer();
  if (buffer.byteLength > MAX_TEXT_BYTES)
    throw new TextToolError('FILE_LIMIT', 'Choose a UTF-8 file no larger than 256 KiB.');
  let text: string;
  try {
    text = new TextDecoder('utf-8', { fatal: true }).decode(buffer);
  } catch {
    throw new TextToolError('UTF8', 'The file is not valid UTF-8.');
  }
  ensureTextLimit(text);
  return text;
}

export async function copyTextToClipboard(
  text: string,
  write?: (text: string) => Promise<void>,
): Promise<void> {
  try {
    if (write) await write(text);
    else if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText)
      await navigator.clipboard.writeText(text);
    else throw new Error('Clipboard unavailable.');
  } catch {
    throw new TextToolError('CLIPBOARD', 'Clipboard access was refused or unavailable.');
  }
}

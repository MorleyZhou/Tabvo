export const MAX_TEXT_BYTES = 256 * 1024;
export const MAX_BASE64_BYTES = 4 * Math.ceil(MAX_TEXT_BYTES / 3);
export const MAX_INPUT_BYTES = MAX_TEXT_BYTES * 3;
export const MAX_OUTPUT_BYTES = 1024 * 1024;
export const MAX_DIFF_LINES = 2000;
const MAX_DIFF_CELLS = 250_000;
const encoder = new TextEncoder();

export class TextToolError extends Error {
  constructor(
    public readonly code: string,
    message: string,
    public readonly line?: number,
    public readonly column?: number,
  ) {
    super(message);
    this.name = 'TextToolError';
  }
}

export function ensureTextLimit(text: string, limit = MAX_TEXT_BYTES): void {
  if (text.length > limit || encoder.encode(text).byteLength > limit)
    throw new TextToolError('INPUT_LIMIT', 'Text exceeds the permitted UTF-8 byte limit.');
}

function jsonLocation(input: string, offset: number) {
  const lines = input.slice(0, Math.min(input.length, Math.max(0, offset))).split('\n');
  return { line: lines.length, column: lines.at(-1)!.length + 1 };
}

/** Some engines omit JSON error offsets; locate syntax errors without evaluating source. */
function locateJsonError(input: string): number {
  let position = 0;
  const fail = (): never => {
    throw position;
  };
  const whitespace = () => {
    while (/[ \t\n\r]/.test(input[position] ?? '') && position < input.length) position += 1;
  };
  const digit = () => /[0-9]/.test(input[position] ?? '');
  const string = () => {
    if (input[position] !== '"') fail();
    position += 1;
    while (position < input.length) {
      const character = input[position++]!;
      if (character === '"') return;
      if (character.charCodeAt(0) < 32) {
        position -= 1;
        fail();
      }
      if (character === '\\') {
        const escaped = input[position++];
        if (escaped === 'u') {
          for (let index = 0; index < 4; index++) {
            if (!/[0-9a-fA-F]/.test(input[position] ?? '')) fail();
            position += 1;
          }
        } else if (!escaped || !'"\\/bfnrt'.includes(escaped)) {
          position -= 1;
          fail();
        }
      }
    }
    fail();
  };
  const value = (depth: number): void => {
    whitespace();
    if (depth > 100) fail();
    const character = input[position];
    if (character === '"') return string();
    if (character === '{' || character === '[') {
      const object = character === '{',
        end = object ? '}' : ']';
      position += 1;
      whitespace();
      if (input[position] === end) {
        position += 1;
        return;
      }
      while (true) {
        if (object) {
          string();
          whitespace();
          if (input[position] !== ':') fail();
          position += 1;
        }
        value(depth + 1);
        whitespace();
        if (input[position] === end) {
          position += 1;
          return;
        }
        if (input[position] !== ',') fail();
        position += 1;
        whitespace();
      }
    }
    if (character === 't' || character === 'f' || character === 'n') {
      const literal = character === 't' ? 'true' : character === 'f' ? 'false' : 'null';
      for (const expected of literal) {
        if (input[position] !== expected) fail();
        position += 1;
      }
      return;
    }
    if (character === '-') position += 1;
    if (input[position] === '0') position += 1;
    else if (/[1-9]/.test(input[position] ?? '')) {
      while (digit()) position += 1;
    } else fail();
    if (input[position] === '.') {
      position += 1;
      if (!digit()) fail();
      while (digit()) position += 1;
    }
    if (input[position] === 'e' || input[position] === 'E') {
      position += 1;
      if (input[position] === '+' || input[position] === '-') position += 1;
      if (!digit()) fail();
      while (digit()) position += 1;
    }
  };
  try {
    value(0);
    whitespace();
    return position;
  } catch (failure) {
    return typeof failure === 'number' ? failure : 0;
  }
}

export function formatJson(input: string, mode: 'pretty' | 'compact'): string {
  ensureTextLimit(input);
  try {
    JSON.parse(input);
  } catch (failure) {
    const message = failure instanceof Error ? failure.message : '';
    const position = /position\s+(\d+)/i.exec(message);
    const rowColumn = /line\s+(\d+)\s+column\s+(\d+)/i.exec(message);
    const location = position
      ? jsonLocation(input, Number(position[1]))
      : rowColumn
        ? { line: Number(rowColumn[1]), column: Number(rowColumn[2]) }
        : jsonLocation(input, locateJsonError(input));
    throw new TextToolError('JSON', 'Invalid JSON.', location.line, location.column);
  }
  // Format validated tokens, preserving large numbers, duplicate keys and escape sequences.
  // Count added ASCII indentation before allocation; retained source bytes are already bounded.
  let quoted = false,
    escaped = false,
    depth = 0,
    budget = encoder.encode(input).byteLength;
  const chunks: string[] = [];
  const extra = (text: string) => {
    budget += text.length;
    if (budget > MAX_OUTPUT_BYTES)
      throw new TextToolError('OUTPUT_LIMIT', 'Formatted JSON exceeds 1 MiB.');
    chunks.push(text);
  };
  const pretty = mode === 'pretty';
  for (let index = 0; index < input.length; index++) {
    const character = input[index]!;
    if (quoted) {
      chunks.push(character);
      if (escaped) escaped = false;
      else if (character === '\\') escaped = true;
      else if (character === '"') quoted = false;
      continue;
    }
    if (/\s/.test(character)) continue;
    if (character === '"') {
      quoted = true;
      chunks.push(character);
    } else if (character === '{' || character === '[') {
      depth += 1;
      if (depth > 100) throw new TextToolError('JSON_DEPTH', 'JSON nesting exceeds 100 levels.');
      chunks.push(character);
      let next = index + 1;
      while (/\s/.test(input[next] ?? '') && next < input.length) next += 1;
      if (pretty && input[next] !== (character === '{' ? '}' : ']'))
        extra(`\n${'  '.repeat(depth)}`);
    } else if (character === '}' || character === ']') {
      depth -= 1;
      let previous = index - 1;
      while (previous >= 0 && /\s/.test(input[previous]!)) previous -= 1;
      if (pretty && input[previous] !== (character === '}' ? '{' : '['))
        extra(`\n${'  '.repeat(depth)}`);
      chunks.push(character);
    } else {
      chunks.push(character);
      if (pretty && character === ',') extra(`\n${'  '.repeat(depth)}`);
      else if (pretty && character === ':') extra(' ');
    }
  }
  return chunks.join('');
}

export function encodeUrlComponent(input: string): string {
  ensureTextLimit(input);
  try {
    return encodeURIComponent(input);
  } catch {
    throw new TextToolError('URL', 'The text contains an invalid Unicode sequence.');
  }
}

export function decodeUrlComponent(input: string): string {
  ensureTextLimit(input, MAX_INPUT_BYTES);
  try {
    const output = decodeURIComponent(input);
    ensureTextLimit(output);
    return output;
  } catch (failure) {
    if (failure instanceof TextToolError) throw failure;
    throw new TextToolError('URL', 'Invalid percent escape or UTF-8 sequence.');
  }
}

function binaryString(bytes: Uint8Array): string {
  const chunks: string[] = [];
  for (let index = 0; index < bytes.length; index += 8192)
    chunks.push(String.fromCharCode(...bytes.subarray(index, index + 8192)));
  return chunks.join('');
}

export function encodeUtf8Base64(input: string): string {
  ensureTextLimit(input);
  if (!input.isWellFormed())
    throw new TextToolError('UTF8', 'The text contains an invalid Unicode sequence.');
  return btoa(binaryString(encoder.encode(input)));
}

export function decodeUtf8Base64(input: string): string {
  ensureTextLimit(input, MAX_BASE64_BYTES);
  if (input.length % 4 !== 0 || !/^[A-Za-z0-9+/]*={0,2}$/.test(input))
    throw new TextToolError('BASE64', 'Use canonical padded standard Base64 without whitespace.');
  let binary: string;
  try {
    binary = atob(input);
  } catch {
    throw new TextToolError('BASE64', 'Invalid Base64.');
  }
  if (btoa(binary) !== input)
    throw new TextToolError('BASE64', 'Noncanonical Base64 padding bits.');
  const bytes = Uint8Array.from(binary, (character) => character.charCodeAt(0));
  if (bytes.byteLength > MAX_TEXT_BYTES)
    throw new TextToolError('INPUT_LIMIT', 'Decoded text exceeds 256 KiB.');
  try {
    return new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes);
  } catch {
    throw new TextToolError('UTF8', 'Base64 does not contain valid UTF-8 text.');
  }
}

export function generateUuid(): string {
  return crypto.randomUUID();
}

export interface DiffLine {
  kind: 'same' | 'removed' | 'added';
  value: string;
  leftLine: number | null;
  rightLine: number | null;
}
export interface TextDiff {
  lines: DiffLine[];
  mode: 'full' | 'simplified';
}

/** Line endings are normalized to LF; a trailing newline remains an explicit empty line. */
export function compareLines(before: string, after: string): TextDiff {
  ensureTextLimit(before);
  ensureTextLimit(after);
  const split = (text: string) => (text === '' ? [] : text.replace(/\r\n?/g, '\n').split('\n'));
  const left = split(before),
    right = split(after);
  if (left.length > MAX_DIFF_LINES || right.length > MAX_DIFF_LINES)
    throw new TextToolError('DIFF_LINES', 'Compare at most 2000 lines on either side.');
  const lines: DiffLine[] = [];
  const emit = (kind: DiffLine['kind'], l: number, r: number) =>
    lines.push({
      kind,
      value: kind === 'added' ? right[r]! : left[l]!,
      leftLine: kind === 'added' ? null : l + 1,
      rightLine: kind === 'removed' ? null : r + 1,
    });
  if ((left.length + 1) * (right.length + 1) > MAX_DIFF_CELLS) {
    let prefix = 0;
    while (prefix < Math.min(left.length, right.length) && left[prefix] === right[prefix]) {
      emit('same', prefix, prefix);
      prefix += 1;
    }
    let l = left.length,
      r = right.length;
    while (l > prefix && r > prefix && left[l - 1] === right[r - 1]) {
      l -= 1;
      r -= 1;
    }
    for (let index = prefix; index < l; index++) emit('removed', index, -1);
    for (let index = prefix; index < r; index++) emit('added', -1, index);
    while (l < left.length) emit('same', l++, r++);
    return { lines, mode: 'simplified' };
  }
  // The product guard bounds this matrix to 250000 cells, never an unbounded n × m allocation.
  const width = right.length + 1;
  const table = new Uint16Array((left.length + 1) * width);
  for (let l = left.length - 1; l >= 0; l--)
    for (let r = right.length - 1; r >= 0; r--)
      table[l * width + r] =
        left[l] === right[r]
          ? table[(l + 1) * width + r + 1]! + 1
          : Math.max(table[(l + 1) * width + r]!, table[l * width + r + 1]!);
  let l = 0,
    r = 0;
  while (l < left.length || r < right.length) {
    if (l < left.length && r < right.length && left[l] === right[r]) emit('same', l++, r++);
    else if (
      l < left.length &&
      (r === right.length || table[(l + 1) * width + r]! >= table[l * width + r + 1]!)
    )
      emit('removed', l++, -1);
    else emit('added', -1, r++);
  }
  return { lines, mode: 'full' };
}

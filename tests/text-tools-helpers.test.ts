import { describe, expect, it } from 'vitest';
import {
  compareLines,
  decodeUrlComponent,
  decodeUtf8Base64,
  encodeUrlComponent,
  encodeUtf8Base64,
  ensureTextLimit,
  formatJson,
  generateUuid,
  MAX_DIFF_LINES,
  MAX_TEXT_BYTES,
  TextToolError,
} from '../src/widgets/text-tools/helpers';

describe('local text transforms', () => {
  it('formats and minifies JSON while preserving large numeric tokens, duplicates and escapes', () => {
    const input =
      '{ "big": 900719925474099312345, "x": 1e+3, "x": -0, "text": "\\u003Cscript\\u003E" }';
    const compact = '{"big":900719925474099312345,"x":1e+3,"x":-0,"text":"\\u003Cscript\\u003E"}';
    expect(formatJson(input, 'compact')).toBe(compact);
    const pretty = formatJson(input, 'pretty');
    expect(pretty).toContain('\n  "big": 900719925474099312345,');
    expect(formatJson(pretty, 'pretty')).toBe(pretty);
    expect(formatJson(pretty, 'compact')).toBe(compact);
  });
  it('keeps punctuation and escaped quotes inside strings unchanged', () => {
    const input = JSON.stringify({
      text: 'quote " and \\ {,}: [] \n  spaces',
      array: [{}, [], null, true],
    });
    expect(JSON.parse(formatJson(input, 'pretty'))).toEqual(JSON.parse(input));
    expect(formatJson(formatJson(input, 'pretty'), 'compact')).toBe(input);
  });
  it('locates malformed JSON without returning the private source in error messages', () => {
    try {
      formatJson('{"ok":1,\n  "broken": ]\n}', 'pretty');
      throw new Error('Expected rejection.');
    } catch (failure) {
      expect(failure).toBeInstanceOf(TextToolError);
      expect(failure).toMatchObject({ code: 'JSON', line: 2, column: 13 });
      expect((failure as Error).message).not.toContain('broken');
    }
    expect(() => formatJson('{"secret":', 'compact')).toThrow(
      expect.objectContaining({ code: 'JSON', line: 1, column: 11 }),
    );
  });
  it('bounds deeply nested and large pretty output before allocating the result', () => {
    expect(() => formatJson('['.repeat(101) + '0' + ']'.repeat(101), 'compact')).toThrow(
      expect.objectContaining({ code: 'JSON_DEPTH' }),
    );
    const large = '['.repeat(91) + Array(10_000).fill('0').join(',') + ']'.repeat(91);
    expect(formatJson(large, 'compact')).toBe(large);
    expect(() => formatJson(large, 'pretty')).toThrow(
      expect.objectContaining({ code: 'OUTPUT_LIMIT' }),
    );
  });
  it('counts input limits in UTF-8 bytes, including at the accepted boundary', () => {
    const text = 'x'.repeat(MAX_TEXT_BYTES - 2);
    expect(formatJson(`"${text}"`, 'compact')).toHaveLength(MAX_TEXT_BYTES);
    expect(() => ensureTextLimit('界'.repeat(Math.floor(MAX_TEXT_BYTES / 3) + 1))).toThrow(
      expect.objectContaining({ code: 'INPUT_LIMIT' }),
    );
    expect(() => encodeUrlComponent('x'.repeat(MAX_TEXT_BYTES + 1))).toThrow(
      expect.objectContaining({ code: 'INPUT_LIMIT' }),
    );
  });
  it('uses URL component semantics, retaining literal + and encoding reserved URL punctuation', () => {
    const original = 'https://example.com/a b?x=你&y=+/#';
    const encoded = encodeUrlComponent(original);
    expect(encoded).toContain('https%3A%2F%2F');
    expect(encoded).toContain('%2B%2F%23');
    expect(decodeUrlComponent(encoded)).toBe(original);
    expect(decodeUrlComponent('a+b')).toBe('a+b');
  });
  it.each(['%', '%0', '%GG', '%E4%BD', '%C0%AF', '%ED%A0%80'])(
    'refuses malformed percent or UTF-8 sequences: %s',
    (input) => {
      expect(() => decodeUrlComponent(input)).toThrow(expect.objectContaining({ code: 'URL' }));
    },
  );
  it('round-trips Unicode, BOM and newlines through UTF-8 Base64 rather than Latin-1', () => {
    for (const text of ['', '你好🌍\nsecond line', '\uFEFFtext', 'e\u0301']) {
      const encoded = encodeUtf8Base64(text);
      expect(encoded).toBe(Buffer.from(text, 'utf8').toString('base64'));
      expect(decodeUtf8Base64(encoded)).toBe(text);
    }
    expect(() => encodeUtf8Base64('\uD800')).toThrow(expect.objectContaining({ code: 'UTF8' }));
    expect(() => encodeUrlComponent('\uD800')).toThrow(expect.objectContaining({ code: 'URL' }));
  });
  it.each([
    'Zg',
    'Zg=',
    'Zg===',
    ' Zg==',
    'Zg==\n',
    'Zg-_',
    'Zh==',
    'Zm9=',
    '====',
    'A===',
    'AA=A',
  ])('refuses noncanonical standard Base64: %s', (input) => {
    expect(() => decodeUtf8Base64(input)).toThrow(expect.objectContaining({ code: 'BASE64' }));
  });
  it.each(['/w==', '4oI=', 'wK8='])(
    'refuses canonical Base64 containing invalid UTF-8: %s',
    (input) => {
      expect(() => decodeUtf8Base64(input)).toThrow(expect.objectContaining({ code: 'UTF8' }));
    },
  );
  it('decodes its own full-size Base64 result without recursion or regex stack exhaustion', () => {
    const input = 'x'.repeat(MAX_TEXT_BYTES);
    expect(decodeUtf8Base64(encodeUtf8Base64(input))).toBe(input);
  });
  it('generates version-4 UUIDs with the correct variant on request', () => {
    const first = generateUuid();
    expect(first).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
    expect(generateUuid()).not.toBe(first);
  });
});

describe('bounded line comparison', () => {
  const normalize = (text: string) => text.replace(/\r\n?/g, '\n');
  it.each([
    ['', ''],
    ['', 'first\nsecond'],
    ['first\nsecond', ''],
    ['a\nb\na\n', 'a\na\nc\n'],
    ['same\r\nline', 'same\nline'],
    ['<script>alert(1)</script>\nnext', '<img src=x onerror=alert(1)>\nnext'],
  ])('reconstructs both sources and ordered line numbers from its edit script', (before, after) => {
    const result = compareLines(before, after);
    expect(result.mode).toBe('full');
    const left = result.lines.filter((line) => line.kind !== 'added');
    const right = result.lines.filter((line) => line.kind !== 'removed');
    expect(left.map((line) => line.value).join('\n')).toBe(normalize(before));
    expect(right.map((line) => line.value).join('\n')).toBe(normalize(after));
    expect(left.map((line) => line.leftLine)).toEqual(left.map((_, index) => index + 1));
    expect(right.map((line) => line.rightLine)).toEqual(right.map((_, index) => index + 1));
  });
  it('identifies insertion and deletion around retained lines', () => {
    expect(compareLines('a\nb\nc', 'a\nc\nd').lines.map((line) => [line.kind, line.value])).toEqual(
      [
        ['same', 'a'],
        ['removed', 'b'],
        ['same', 'c'],
        ['added', 'd'],
      ],
    );
  });
  it('uses a labeled linear fallback for large comparisons, preserving both inputs completely', () => {
    const left = [
      'start',
      ...Array.from({ length: 1000 }, (_, index) => `left ${index}`),
      'end',
    ].join('\n');
    const right = [
      'start',
      ...Array.from({ length: 1000 }, (_, index) => `right ${index}`),
      'end',
    ].join('\n');
    const result = compareLines(left, right);
    expect(result.mode).toBe('simplified');
    expect(result.lines[0]).toMatchObject({ kind: 'same', value: 'start' });
    expect(result.lines.at(-1)).toMatchObject({ kind: 'same', value: 'end' });
    expect(
      result.lines
        .filter((line) => line.kind !== 'added')
        .map((line) => line.value)
        .join('\n'),
    ).toBe(left);
    expect(
      result.lines
        .filter((line) => line.kind !== 'removed')
        .map((line) => line.value)
        .join('\n'),
    ).toBe(right);
  });
  it('rejects excessive lines or bytes while allowing the declared line limit', () => {
    const input = Array(MAX_DIFF_LINES).fill('x').join('\n');
    expect(compareLines(input, '').lines).toHaveLength(MAX_DIFF_LINES);
    expect(() => compareLines(`${input}\nx`, '')).toThrow(
      expect.objectContaining({ code: 'DIFF_LINES' }),
    );
    expect(() => compareLines('', 'x'.repeat(MAX_TEXT_BYTES + 1))).toThrow(
      expect.objectContaining({ code: 'INPUT_LIMIT' }),
    );
  });
});

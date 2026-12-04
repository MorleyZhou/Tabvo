import { describe, expect, it } from 'vitest';
import {
  CalculatorError,
  evaluateExpression,
  formatCalculatorResult,
  MAX_EXPRESSION_LENGTH,
} from '../src/widgets/calculator/math';

describe('bounded calculator arithmetic', () => {
  it.each([
    ['2 + 3 * 4', 14],
    ['(2 + 3) * 4', 20],
    ['18 / 3 / 2', 3],
    ['2^3^2', 512],
    ['-2^2', -4],
    ['(-2)^2', 4],
    ['2^-2', 0.25],
    ['-.5 + +.25', -0.25],
    ['1e3 + 2.5e-1', 1000.25],
    ['2 × (3 + 4) − 6 ÷ 2', 11],
    ['10%', 0.1],
    ['200 * 10%', 20],
    ['200 + 10%', 200.1],
    ['10 mod 3', 1],
    ['-10 mod 3', -1],
    ['8 + 10 mod 3 * 2', 10],
  ] as const)('evaluates %s with explicit precedence', (expression, expected) => {
    expect(evaluateExpression(expression)).toBeCloseTo(expected, 12);
  });

  it.each([
    'globalThis.pwned = true',
    '1; throw Error()',
    'Math.max(1,2)',
    '(()=>1)()',
    'constructor.constructor("return 1")()',
    '[1,2]',
    '"2+3"',
    '1/**/2',
    '0x10',
    'Infinity',
    'NaN',
    '2(3)',
    '(2+3',
    '2+',
    '10%%',
  ])('rejects non-grammar input without executing it: %s', (expression) => {
    expect(() => evaluateExpression(expression)).toThrow(CalculatorError);
    expect(Object.hasOwn(globalThis, 'pwned')).toBe(false);
  });

  it('bounds text length, nesting and operation work independently', () => {
    expect(() => evaluateExpression('1'.repeat(MAX_EXPRESSION_LENGTH + 1))).toThrow(
      expect.objectContaining({ code: 'limit' }),
    );
    expect(evaluateExpression('('.repeat(24) + '1' + ')'.repeat(24))).toBe(1);
    expect(() => evaluateExpression('('.repeat(25) + '1' + ')'.repeat(25))).toThrow(
      expect.objectContaining({ code: 'limit' }),
    );
    expect(evaluateExpression('1+'.repeat(128) + '1')).toBe(129);
    expect(() => evaluateExpression('1+'.repeat(129) + '1')).toThrow(
      expect.objectContaining({ code: 'limit' }),
    );
  });

  it.each(['1 / (2 - 2)', '2 mod 0'])('reports division by zero for %s', (expression) => {
    expect(() => evaluateExpression(expression)).toThrow(expect.objectContaining({ code: 'zero' }));
  });

  it.each(['1e309', '1e308*1e308', '0^-1', '(-1)^.5'])(
    'rejects nonfinite real results for %s',
    (expression) => {
      expect(() => evaluateExpression(expression)).toThrow(
        expect.objectContaining({ code: 'range' }),
      );
    },
  );

  it('keeps zero distinct from empty input and formats normal floating-point roundoff', () => {
    expect(() => evaluateExpression(' ')).toThrow(expect.objectContaining({ code: 'empty' }));
    expect(evaluateExpression('-0')).toBe(0);
    expect(formatCalculatorResult(evaluateExpression('.1+.2'))).toBe('0.3');
    expect(formatCalculatorResult(evaluateExpression('1-1'))).toBe('0');
  });
});

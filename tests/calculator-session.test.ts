import { describe, expect, it } from 'vitest';
import { createCalculatorConfig } from '../src/widgets/calculator/config';
import { evaluateExpression, MAX_EXPRESSION_LENGTH } from '../src/widgets/calculator/math';
import {
  applyCalculatorKey,
  calculatorShortcut,
  conversionFields,
  createCalculatorSession,
  createConversionSession,
  editCalculatorExpression,
  swappedConversionSession,
} from '../src/widgets/calculator/session';

describe('calculator working session', () => {
  it('edits the selected expression in place rather than appending every keypad key', () => {
    const edited = applyCalculatorKey(editCalculatorExpression('12+34'), '9', { start: 3, end: 5 });
    expect(edited.expression).toBe('12+9');
    expect(edited.caret).toBe(4);
    expect(applyCalculatorKey(edited, 'Backspace').expression).toBe('12+');
    expect(
      applyCalculatorKey(editCalculatorExpression('123'), 'Backspace', { start: 1, end: 3 })
        .expression,
    ).toBe('1');
    expect(applyCalculatorKey(createCalculatorSession(), 'Backspace').expression).toBe('');
  });

  it('shows the original expression after Enter, starts a new number, or continues from the answer', () => {
    const complete = applyCalculatorKey(editCalculatorExpression('2*(3+4)'), 'Enter');
    expect(complete).toMatchObject({ expression: '2*(3+4)', answer: '14', committed: true });
    expect(applyCalculatorKey(complete, '7').expression).toBe('7');
    const plus = applyCalculatorKey(complete, '+');
    expect(applyCalculatorKey(applyCalculatorKey(plus, '6'), '=').answer).toBe('20');
    expect(applyCalculatorKey(complete, 'Backspace').expression).toBe('2*(3+4');
    expect(applyCalculatorKey(complete, 'Escape')).toEqual(createCalculatorSession());
    expect(applyCalculatorKey(complete, 'AC')).toEqual(createCalculatorSession());
  });

  it.each([
    ['2+3', -1],
    ['2-3', 5],
    ['-3', 3],
    ['2*(3+4)', -14],
    ['2+ 3 ', -1],
    ['2+-3', 5],
    ['2*3e-2', -0.06],
    ['2+50%', 1.5],
  ])('changes the last operand sign in %s', (expression, result) => {
    expect(
      evaluateExpression(
        applyCalculatorKey(editCalculatorExpression(expression), 'sign').expression,
      ),
    ).toBeCloseTo(result);
  });

  it('negates an explicit selection and preserves input on calculation errors', () => {
    expect(
      applyCalculatorKey(editCalculatorExpression('2+3'), 'sign', { start: 0, end: 3 }).expression,
    ).toBe('-(2+3)');
    for (const expression of ['1/0', '(2+', '9^9999']) {
      expect(applyCalculatorKey(editCalculatorExpression(expression), '=')).toMatchObject({
        expression,
        answer: null,
        attempted: true,
        committed: false,
      });
    }
    const first = editCalculatorExpression('123');
    const second = applyCalculatorKey(first, '4');
    expect(first.expression).toBe('123');
    expect(second.expression).toBe('1234');
    expect(createCalculatorSession().expression).toBe('');
    expect(() => editCalculatorExpression('1'.repeat(MAX_EXPRESSION_LENGTH + 1))).toThrow();
    expect(() =>
      applyCalculatorKey(editCalculatorExpression('1'.repeat(MAX_EXPRESSION_LENGTH)), '1'),
    ).toThrow();
  });

  it('handles calculator shortcuts without stealing native input, IME, or browser shortcuts', () => {
    expect(calculatorShortcut({ key: 'Enter' }, true)).toBe('Enter');
    expect(calculatorShortcut({ key: 'Escape' }, true)).toBe('Escape');
    expect(calculatorShortcut({ key: 'Backspace' }, true)).toBeNull();
    expect(calculatorShortcut({ key: '3' }, true)).toBeNull();
    expect(calculatorShortcut({ key: '(' })).toBe('(');
    expect(calculatorShortcut({ key: 'Backspace' })).toBe('Backspace');
    for (const modifier of ['ctrlKey', 'metaKey', 'altKey', 'isComposing'])
      expect(calculatorShortcut({ key: 'Enter', [modifier]: true })).toBeNull();
    expect(calculatorShortcut({ key: 'F5' })).toBeNull();
  });
});

describe('paired unit conversion session', () => {
  const config = { ...createCalculatorConfig(), mode: 'converter' as const };
  it('accepts either value as input and keeps working values separate from preferences', () => {
    expect(conversionFields({ input: '1', side: 'from' }, config)).toEqual({
      from: '1',
      to: '100',
      error: null,
    });
    expect(conversionFields({ input: '250', side: 'to' }, config)).toEqual({
      from: '2.5',
      to: '250',
      error: null,
    });
    expect(createConversionSession()).toEqual({ input: '', side: 'from' });
    expect(Object.keys(config).sort()).toEqual(['category', 'fromUnit', 'mode', 'toUnit']);
  });

  it('swaps both values and units without changing the represented quantity', () => {
    const next = swappedConversionSession({ input: '1', side: 'from' }, config);
    expect(
      conversionFields(next, { ...config, fromUnit: config.toUnit, toUnit: config.fromUnit }),
    ).toEqual({ from: '100', to: '1', error: null });
    const invalid = swappedConversionSession({ input: 'not a number', side: 'from' }, config);
    expect(
      conversionFields(invalid, { ...config, fromUnit: config.toUnit, toUnit: config.fromUnit }),
    ).toMatchObject({ from: '', to: 'not a number', error: 'syntax' });
  });

  it('preserves partial or invalid input and validates temperature in either direction', () => {
    expect(conversionFields({ input: '-', side: 'from' }, config)).toEqual({
      from: '-',
      to: '',
      error: 'syntax',
    });
    const temperature = { ...config, category: 'temperature' as const, fromUnit: 'c', toUnit: 'f' };
    expect(conversionFields({ input: '212', side: 'to' }, temperature)).toMatchObject({
      from: '100',
      to: '212',
      error: null,
    });
    expect(conversionFields({ input: '-500', side: 'to' }, temperature)).toMatchObject({
      to: '-500',
      error: 'range',
    });
  });
});

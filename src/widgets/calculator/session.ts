import {
  CalculatorError,
  evaluateExpression,
  formatCalculatorResult,
  MAX_EXPRESSION_LENGTH,
} from './math';
import { convertUnitValue, parseConversionInput } from './units';
import type { CalculatorConfig } from './config';

export interface CalculatorSession {
  expression: string;
  answer: string | null;
  committed: boolean;
  attempted: boolean;
  caret: number;
}
export function createCalculatorSession(): CalculatorSession {
  return { expression: '', answer: null, committed: false, attempted: false, caret: 0 };
}
export function editCalculatorExpression(value: string, caret = value.length): CalculatorSession {
  if (value.length > MAX_EXPRESSION_LENGTH) throw new CalculatorError('limit');
  return {
    expression: value,
    answer: null,
    committed: false,
    attempted: false,
    caret: Math.max(0, Math.min(value.length, caret)),
  };
}
function signedOperand(value: string, start: number, end: number): string {
  if (start !== end)
    return value.slice(0, start) + `-(${value.slice(start, end)})` + value.slice(end);
  const before = value.slice(0, end).trimEnd();
  const tail = before.endsWith('%') ? before.slice(0, -1) : before;
  let first: number;
  if (tail.endsWith(')')) {
    let balance = 0;
    first = tail.length - 1;
    for (; first >= 0; first--) {
      if (tail[first] === ')') balance++;
      if (tail[first] === '(' && --balance === 0) break;
    }
    if (first < 0) throw new CalculatorError('syntax');
  } else {
    const match = /(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/.exec(tail);
    if (!match) return value.slice(0, end) + '-' + value.slice(end);
    first = match.index;
  }
  const prefix = value.slice(0, first).trimEnd();
  if (prefix.endsWith('-')) {
    const left = prefix.slice(0, -1);
    const unary = !left || /[+\-*/^(]$/.test(left) || left.endsWith('mod');
    return left + (unary ? '' : '+') + value.slice(first);
  }
  if (prefix.endsWith('+')) return prefix.slice(0, -1) + '-' + value.slice(first);
  return prefix + '-' + value.slice(first);
}

/** Keyboard and on-screen keys share one bounded, in-memory editing model. */
export function applyCalculatorKey(
  session: Readonly<CalculatorSession>,
  key: string,
  selection = { start: session.caret, end: session.caret },
): CalculatorSession {
  if (key === 'AC' || key === 'Escape') return createCalculatorSession();
  if (key === '=' || key === 'Enter') {
    try {
      return {
        ...session,
        answer: formatCalculatorResult(evaluateExpression(session.expression)),
        committed: true,
        attempted: true,
      };
    } catch (error) {
      if (!(error instanceof CalculatorError)) throw error;
      return { ...session, answer: null, committed: false, attempted: true };
    }
  }
  const continuation = ['+', '-', '*', '/', '^', 'mod', '%', 'sign'].includes(key);
  const base =
    session.committed && key !== 'Backspace'
      ? continuation
        ? (session.answer ?? '')
        : ''
      : session.expression;
  const start =
    session.committed && key !== 'Backspace'
      ? base.length
      : Math.max(0, Math.min(base.length, selection.start));
  const end =
    session.committed && key !== 'Backspace'
      ? base.length
      : Math.max(start, Math.min(base.length, selection.end));
  if (key === 'sign') return editCalculatorExpression(signedOperand(base, start, end));
  if (key === 'Backspace') {
    const first = start === end ? Math.max(0, start - 1) : start;
    return editCalculatorExpression(base.slice(0, first) + base.slice(end), first);
  }
  if (!/^[0-9.+\-*/%^()]$/.test(key) && key !== 'mod') return { ...session };
  return editCalculatorExpression(base.slice(0, start) + key + base.slice(end), start + key.length);
}

export function calculatorShortcut(
  event: {
    key: string;
    ctrlKey?: boolean;
    metaKey?: boolean;
    altKey?: boolean;
    isComposing?: boolean;
  },
  nativeInput = false,
): string | null {
  if (event.ctrlKey || event.metaKey || event.altKey || event.isComposing) return null;
  if (event.key === 'Enter' || event.key === 'Escape') return event.key;
  if (nativeInput) return null;
  if (event.key === 'Backspace') return event.key;
  return /^[0-9.+\-*/%^()]$/.test(event.key) ? event.key : null;
}

export interface ConversionSession {
  input: string;
  side: 'from' | 'to';
}
export function createConversionSession(): ConversionSession {
  return { input: '', side: 'from' };
}
export function conversionFields(
  session: Readonly<ConversionSession>,
  config: Readonly<CalculatorConfig>,
) {
  const empty = { from: '', to: '', error: null as CalculatorError['code'] | null };
  if (!session.input.trim()) return empty;
  try {
    const value = parseConversionInput(session.input);
    const output = formatCalculatorResult(
      convertUnitValue(
        value,
        config.category,
        session.side === 'from' ? config.fromUnit : config.toUnit,
        session.side === 'from' ? config.toUnit : config.fromUnit,
      ),
    );
    return session.side === 'from'
      ? { ...empty, from: session.input, to: output }
      : { ...empty, from: output, to: session.input };
  } catch (error) {
    return {
      ...empty,
      [session.side]: session.input,
      error: error instanceof CalculatorError ? error.code : 'syntax',
    };
  }
}
export function swappedConversionSession(
  session: Readonly<ConversionSession>,
  config: Readonly<CalculatorConfig>,
): ConversionSession {
  const fields = conversionFields(session, config);
  return fields.error
    ? { ...session, side: session.side === 'from' ? 'to' : 'from' }
    : { input: fields.to, side: 'from' };
}

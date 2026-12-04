export const MAX_EXPRESSION_LENGTH = 512;
const MAX_DEPTH = 24;
const MAX_OPERATIONS = 128;

export type CalculatorErrorCode = 'empty' | 'syntax' | 'limit' | 'zero' | 'range' | 'unit';
export class CalculatorError extends Error {
  constructor(public readonly code: CalculatorErrorCode) {
    super(
      {
        empty: 'Enter a value.',
        syntax: 'Enter a valid arithmetic expression.',
        limit: 'This expression is too complex.',
        zero: 'Cannot divide by zero.',
        range: 'The result is outside the supported numeric range.',
        unit: 'Choose units from the same category.',
      }[code],
    );
    this.name = 'CalculatorError';
  }
}

type Token =
  { type: 'number'; value: number } | { type: 'operator'; value: string } | { type: 'end' };
function tokens(input: string): Token[] {
  if (!input.trim()) throw new CalculatorError('empty');
  if (input.length > MAX_EXPRESSION_LENGTH) throw new CalculatorError('limit');
  const source = input.replaceAll('×', '*').replaceAll('÷', '/').replaceAll('−', '-');
  const result: Token[] = [];
  let offset = 0;
  while (offset < source.length) {
    const current = source[offset]!;
    if (/\s/.test(current)) {
      offset++;
      continue;
    }
    const number = /^(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?/.exec(source.slice(offset));
    if (number) {
      const value = Number(number[0]);
      if (!Number.isFinite(value)) throw new CalculatorError('range');
      result.push({ type: 'number', value });
      offset += number[0].length;
    } else if (source.startsWith('mod', offset)) {
      result.push({ type: 'operator', value: 'mod' });
      offset += 3;
    } else if ('()+-*/%^'.includes(current)) {
      result.push({ type: 'operator', value: current });
      offset++;
    } else throw new CalculatorError('syntax');
  }
  return [...result, { type: 'end' }];
}

/** Fixed arithmetic grammar: no identifiers, property access, calls, or executable input. */
export function evaluateExpression(input: string): number {
  const stream = tokens(input);
  let offset = 0,
    depth = 0,
    operations = 0;
  const peek = (value: string) => {
    const token = stream[offset];
    return token?.type === 'operator' && token.value === value;
  };
  const take = (value: string) => {
    if (!peek(value)) return false;
    offset++;
    return true;
  };
  const step = (value: number) => {
    if (++operations > MAX_OPERATIONS) throw new CalculatorError('limit');
    if (!Number.isFinite(value)) throw new CalculatorError('range');
    return value;
  };
  const nested = (read: () => number) => {
    if (++depth > MAX_DEPTH) throw new CalculatorError('limit');
    try {
      return read();
    } finally {
      depth--;
    }
  };
  function primary(): number {
    const token = stream[offset];
    if (token?.type === 'number') {
      offset++;
      return token.value;
    }
    if (take('('))
      return nested(() => {
        const value = sum();
        if (!take(')')) throw new CalculatorError('syntax');
        return value;
      });
    throw new CalculatorError('syntax');
  }
  function postfix(): number {
    const value = primary();
    // % is always postfix x/100; mod is the explicit remainder operator.
    return take('%') ? step(value / 100) : value;
  }
  function power(): number {
    const left = postfix();
    return take('^') ? step(Math.pow(left, nested(unary))) : left;
  }
  function unary(): number {
    if (take('+')) return step(nested(unary));
    if (take('-')) return step(-nested(unary));
    return power();
  }
  function product(): number {
    let left = unary();
    while (peek('*') || peek('/') || peek('mod')) {
      const operator = (stream[offset++] as { type: 'operator'; value: string }).value;
      const right = unary();
      if ((operator === '/' || operator === 'mod') && right === 0)
        throw new CalculatorError('zero');
      left = step(operator === '*' ? left * right : operator === '/' ? left / right : left % right);
    }
    return left;
  }
  function sum(): number {
    let left = product();
    while (peek('+') || peek('-')) {
      const minus = take('-');
      if (!minus) take('+');
      const right = product();
      left = step(minus ? left - right : left + right);
    }
    return left;
  }
  const value = sum();
  if (stream[offset]?.type !== 'end') throw new CalculatorError('syntax');
  return Object.is(value, -0) ? 0 : value;
}

export function formatCalculatorResult(value: number): string {
  if (!Number.isFinite(value)) throw new CalculatorError('range');
  return String(Number(value.toPrecision(12)));
}

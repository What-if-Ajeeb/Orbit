const NUMBER = /^\d+(?:\.\d+)?/;
const IDENT = /^[a-zA-Z_][a-zA-Z0-9_]*/;
const OPERATORS = new Set(['+', '-', '*', '/', '%', '^', '(', ')', ',']);

const FUNCTIONS: Record<string, (args: number[]) => number> = {
  sqrt: ([value]) => Math.sqrt(value),
  abs: ([value]) => Math.abs(value),
  round: ([value]) => Math.round(value),
  floor: ([value]) => Math.floor(value),
  ceil: ([value]) => Math.ceil(value),
  min: (values) => Math.min(...values),
  max: (values) => Math.max(...values),
};

const CONSTANTS: Record<string, number> = {
  pi: Math.PI,
  e: Math.E,
};

function tokens(expression: string): string[] {
  const result: string[] = [];
  let rest = expression.replace(/\s+/g, '');

  while (rest.length > 0) {
    const number = NUMBER.exec(rest);
    if (number) {
      result.push(number[0]);
      rest = rest.slice(number[0].length);
      continue;
    }

    const ident = IDENT.exec(rest);
    if (ident) {
      result.push(ident[0]);
      rest = rest.slice(ident[0].length);
      continue;
    }

    const char = rest[0];
    if (!OPERATORS.has(char)) {
      throw new Error(`Unexpected character: ${char}`);
    }
    result.push(char);
    rest = rest.slice(1);
  }

  return result;
}

/**
 * Hand-written recursive-descent calculator. There is no eval or Function:
 * only numbers, + - * / % ^, parentheses, commas, pi/e and a fixed function set.
 */
export function calculate(expression: string): number {
  if (typeof expression !== 'string' || !expression.trim()) {
    throw new Error('expression is required.');
  }
  if (expression.length > 500) {
    throw new Error('expression is too long.');
  }

  const input = tokens(expression);
  if (input.length === 0 || input.length > 200) {
    throw new Error('expression has an invalid length.');
  }

  let index = 0;
  const peek = () => input[index];
  const take = () => input[index++];

  function primary(): number {
    const token = take();

    if (token === undefined) {
      throw new Error('Unexpected end of expression.');
    }

    if (token === '(') {
      const value = expressionValue();
      if (take() !== ')') throw new Error('Missing closing parenthesis.');
      return value;
    }

    if (NUMBER.test(token)) {
      return Number(token);
    }

    if (IDENT.test(token)) {
      if (peek() === '(') {
        take();
        const args: number[] = [];
        if (peek() !== ')') {
          args.push(expressionValue());
          while (peek() === ',') {
            take();
            args.push(expressionValue());
          }
        }
        if (take() !== ')') throw new Error('Missing closing parenthesis.');
        const fn = FUNCTIONS[token.toLowerCase()];
        if (!fn) throw new Error(`Unknown function: ${token}`);
        if (args.length === 0) throw new Error(`Function ${token} needs an argument.`);
        return fn(args);
      }

      const constant = CONSTANTS[token.toLowerCase()];
      if (constant === undefined) throw new Error(`Unknown identifier: ${token}`);
      return constant;
    }

    throw new Error(`Unexpected token: ${token}`);
  }

  function power(): number {
    let value = primary();

    if (peek() === '^') {
      take();
      value = value ** unary();
    }

    return value;
  }

  function unary(): number {
    if (peek() === '+') {
      take();
      return unary();
    }
    if (peek() === '-') {
      take();
      return -unary();
    }

    return power();
  }

  function term(): number {
    let value = unary();

    while (peek() === '*' || peek() === '/' || peek() === '%') {
      const operator = take();
      const right = unary();

      if ((operator === '/' || operator === '%') && right === 0) {
        throw new Error('Division by zero.');
      }

      value =
        operator === '*' ? value * right : operator === '/' ? value / right : value % right;
    }

    return value;
  }

  function expressionValue(): number {
    let value = term();

    while (peek() === '+' || peek() === '-') {
      const operator = take();
      const right = term();
      value = operator === '+' ? value + right : value - right;
    }

    return value;
  }

  const value = expressionValue();

  if (index !== input.length) {
    throw new Error(`Unexpected token: ${input[index]}`);
  }
  if (!Number.isFinite(value)) {
    throw new Error('The result is not a finite number.');
  }

  return value;
}

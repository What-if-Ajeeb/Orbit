import { describe, expect, it } from 'vitest';

import { calculate } from './calculator';

describe('calculate', () => {
  it.each([
    ['2+3*4', 14],
    ['(2+3)*4', 20],
    ['2^3^2', 512],
    ['-2^2', -4],
    ['sqrt(9)+abs(-2)', 5],
    ['min(3,1,2)', 1],
    ['10%4', 2],
    ['pi', Math.PI],
  ])('evaluates %s', (expression, expected) => {
    expect(calculate(expression)).toBeCloseTo(expected);
  });

  it.each(['alert(1)', '1;2', 'process.exit()', '1/0', '(1+2', 'unknown(1)'])(
    'rejects %s',
    (expression) => {
      expect(() => calculate(expression)).toThrow();
    }
  );
});

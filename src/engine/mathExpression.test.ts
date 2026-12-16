import { describe, expect, it } from 'vitest';
import {
  compileMathExpression,
  evaluateMathExpression,
  sampleFunctionSeries,
} from './mathExpression';

describe('safe mathExpression parser & evaluator', () => {
  it('evaluates arithmetic precedence, right-associative powers, unary negation, and implicit multiplication', () => {
    expect(evaluateMathExpression('2 + 3 * 4')).toBe(14);
    expect(evaluateMathExpression('(2 + 3) * 4')).toBe(20);
    expect(evaluateMathExpression('2^3^2')).toBe(512);
    expect(evaluateMathExpression('-x^2 + 3x - 1', { x: 2 })).toBe(1);
    expect(evaluateMathExpression('y = a(x - h)^2 + k', { a: 2, h: 1, k: -3, x: 3 })).toBe(5);
  });

  it('evaluates scientific functions and mathematical constants accurately', () => {
    expect(evaluateMathExpression('sin(pi / 2)')).toBeCloseTo(1, 6);
    expect(evaluateMathExpression('ln(e^3)')).toBeCloseTo(3, 6);
    expect(evaluateMathExpression('1 / (1 + exp(-x / tau))', { x: 0, tau: 0.5 })).toBeCloseTo(
      0.5,
      6,
    );
    expect(evaluateMathExpression('sqrt(abs(-16)) + max(2, 5)')).toBe(9);
  });

  it('rejects unsupported functions or unsafe characters without eval', () => {
    expect(() => compileMathExpression('window.alert(1)')).toThrow();
    expect(() => compileMathExpression('eval(x)')).toThrow();
    expect(() => evaluateMathExpression('unknownVar + 1', { x: 2 })).toThrow();
  });

  it('blocks Object.prototype lookups, oversized expressions, and deep nesting DoS', () => {
    expect(() => compileMathExpression('constructor()')).toThrow(/Unsupported math function/);
    expect(() => compileMathExpression('toString()')).toThrow(/Unsupported math function/);
    expect(() => evaluateMathExpression('valueOf + 1', { x: 1 })).toThrow(/Unknown variable/);
    expect(() => evaluateMathExpression('__proto__ + 1', { x: 1 })).toThrow(/Unknown variable/);

    const deeplyNested = `${'('.repeat(40)}x${')'.repeat(40)}`;
    expect(() => compileMathExpression(deeplyNested)).toThrow(/nesting depth/i);

    const unarySpam = `${'-'.repeat(40)}x`;
    expect(() => compileMathExpression(unarySpam)).toThrow(/nesting depth/i);

    const tooLong = `x + ${'1 + '.repeat(200)}1`;
    expect(() => compileMathExpression(tooLong)).toThrow(/maximum length/i);
  });

  it('samples function series over a domain and inserts null gaps at discontinuities', () => {
    const samples = sampleFunctionSeries('1 / x', [-2, 2], {}, 5);
    // x = -2, -1, 0, 1, 2 -> x=0 yields null discontinuity
    expect(samples).toHaveLength(5);
    expect(samples[0]).toEqual([-2, -0.5]);
    expect(samples[2]).toBeNull();
    expect(samples[4]).toEqual([2, 0.5]);
  });
});

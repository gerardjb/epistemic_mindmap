/**
 * Pure, zero-dependency, safe recursive-descent mathematical expression evaluator
 * for deterministic SVG plotting (`PlotVisualBlock`).
 * Never invokes `eval()` or `new Function()`.
 */

type Token =
  | { type: 'number'; value: number }
  | { type: 'ident'; name: string }
  | { type: 'op'; op: '+' | '-' | '*' | '/' | '^' }
  | { type: 'lparen' }
  | { type: 'rparen' }
  | { type: 'comma' };

export const MAX_MATH_EXPRESSION_LENGTH = 512;
export const MAX_MATH_AST_DEPTH = 32;

const CONSTANTS: Record<string, number> = {
  pi: Math.PI,
  PI: Math.PI,
  e: Math.E,
  E: Math.E,
};

const FUNCTIONS: Record<string, (...args: number[]) => number> = {
  sin: (x) => Math.sin(x),
  cos: (x) => Math.cos(x),
  tan: (x) => Math.tan(x),
  asin: (x) => Math.asin(x),
  acos: (x) => Math.acos(x),
  atan: (x) => Math.atan(x),
  sinh: (x) => Math.sinh(x),
  cosh: (x) => Math.cosh(x),
  tanh: (x) => Math.tanh(x),
  exp: (x) => Math.exp(x),
  log: (x) => Math.log(x),
  ln: (x) => Math.log(x),
  log10: (x) => Math.log10(x),
  log2: (x) => Math.log2(x),
  sqrt: (x) => Math.sqrt(x),
  abs: (x) => Math.abs(x),
  floor: (x) => Math.floor(x),
  ceil: (x) => Math.ceil(x),
  round: (x) => Math.round(x),
  sign: (x) => Math.sign(x),
  sigmoid: (x) => 1 / (1 + Math.exp(-x)),
  relu: (x) => Math.max(0, x),
  min: (...args) => Math.min(...args),
  max: (...args) => Math.max(...args),
  pow: (a, b) => Math.pow(a, b),
  clamp: (v, lo, hi) => Math.max(lo, Math.min(hi, v)),
};

function tokenizeMathExpression(raw: string): Token[] {
  const tokens: Token[] = [];
  const src = raw.replace(/\*\*/g, '^');
  let i = 0;

  while (i < src.length) {
    const ch = src[i]!;

    if (/\s/.test(ch)) {
      i += 1;
      continue;
    }

    if (/[0-9.]/.test(ch)) {
      let numStr = '';
      let seenDot = false;
      while (i < src.length && (/[0-9]/.test(src[i]!) || (src[i] === '.' && !seenDot))) {
        if (src[i] === '.') seenDot = true;
        numStr += src[i]!;
        i += 1;
      }
      // Scientific notation e.g. 1e-3
      if (i < src.length && (src[i] === 'e' || src[i] === 'E')) {
        const next = src[i + 1];
        const next2 = src[i + 2];
        if (
          (next && /[0-9]/.test(next)) ||
          ((next === '+' || next === '-') && next2 && /[0-9]/.test(next2))
        ) {
          numStr += src[i]!;
          i += 1;
          if (src[i] === '+' || src[i] === '-') {
            numStr += src[i]!;
            i += 1;
          }
          while (i < src.length && /[0-9]/.test(src[i]!)) {
            numStr += src[i]!;
            i += 1;
          }
        }
      }
      const value = Number(numStr);
      if (!Number.isFinite(value)) {
        throw new Error(`Invalid numeric literal "${numStr}"`);
      }
      tokens.push({ type: 'number', value });
      continue;
    }

    if (/[a-zA-Z_]/.test(ch)) {
      let ident = '';
      while (i < src.length && /[a-zA-Z0-9_]/.test(src[i]!)) {
        ident += src[i]!;
        i += 1;
      }
      tokens.push({ type: 'ident', name: ident });
      continue;
    }

    if (ch === '+' || ch === '-' || ch === '*' || ch === '/' || ch === '^') {
      tokens.push({ type: 'op', op: ch });
      i += 1;
      continue;
    }

    if (ch === '(') {
      tokens.push({ type: 'lparen' });
      i += 1;
      continue;
    }

    if (ch === ')') {
      tokens.push({ type: 'rparen' });
      i += 1;
      continue;
    }

    if (ch === ',') {
      tokens.push({ type: 'comma' });
      i += 1;
      continue;
    }

    throw new Error(`Unexpected character "${ch}" in expression`);
  }

  // Insert implicit multiplication tokens where mathematically standard:
  // e.g. `2x` -> `2 * x`, `2(x+1)` -> `2 * (x+1)`, `(x+1)(x-1)` -> `(x+1) * (x-1)`, `a(x-h)` -> `a * (x-h)` (when `a` is not a known function)
  const expanded: Token[] = [];
  for (let idx = 0; idx < tokens.length; idx += 1) {
    const curr = tokens[idx]!;
    const prev = expanded[expanded.length - 1];

    if (prev) {
      const prevEndsValue =
        prev.type === 'number' ||
        prev.type === 'rparen' ||
        (prev.type === 'ident' && !Object.hasOwn(FUNCTIONS, prev.name));
      const currStartsValue =
        curr.type === 'number' || curr.type === 'ident' || curr.type === 'lparen';

      if (prevEndsValue && currStartsValue) {
        // Multi-letter identifier followed by `(` (e.g. `eval(x)`) is treated as a function call
        // so unsupported functions fail loudly at parse time; single-letter vars like `a(x - h)`
        // expand to implicit multiplication `a * (x - h)`.
        const isMultiLetterCall =
          prev.type === 'ident' && prev.name.length > 1 && curr.type === 'lparen';
        if (!isMultiLetterCall) {
          expanded.push({ type: 'op', op: '*' });
        }
      }
    }

    expanded.push(curr);
  }

  return expanded;
}

type AstNode =
  | { kind: 'num'; value: number }
  | { kind: 'var'; name: string }
  | { kind: 'unary'; op: '+' | '-'; arg: AstNode }
  | { kind: 'binary'; op: '+' | '-' | '*' | '/' | '^'; left: AstNode; right: AstNode }
  | { kind: 'call'; fnName: string; args: AstNode[] };

function parseTokensToAst(tokens: readonly Token[]): AstNode {
  let pos = 0;
  let depth = 0;

  const enterDepth = () => {
    depth += 1;
    if (depth > MAX_MATH_AST_DEPTH) {
      throw new Error(`Mathematical expression exceeds maximum nesting depth (${MAX_MATH_AST_DEPTH})`);
    }
  };
  const leaveDepth = () => {
    depth -= 1;
  };

  const peek = (): Token | undefined => tokens[pos];
  const consume = (): Token | undefined => {
    const t = tokens[pos];
    pos += 1;
    return t;
  };

  const parseExpression = (): AstNode => parseAddSub();

  const parseAddSub = (): AstNode => {
    let left = parseMulDiv();
    while (true) {
      const t = peek();
      if (t?.type === 'op' && (t.op === '+' || t.op === '-')) {
        consume();
        const right = parseMulDiv();
        left = { kind: 'binary', op: t.op, left, right };
      } else {
        break;
      }
    }
    return left;
  };

  const parseMulDiv = (): AstNode => {
    let left = parseUnary();
    while (true) {
      const t = peek();
      if (t?.type === 'op' && (t.op === '*' || t.op === '/')) {
        consume();
        const right = parseUnary();
        left = { kind: 'binary', op: t.op, left, right };
      } else {
        break;
      }
    }
    return left;
  };

  const parseUnary = (): AstNode => {
    const t = peek();
    if (t?.type === 'op' && (t.op === '+' || t.op === '-')) {
      consume();
      enterDepth();
      try {
        const arg = parseUnary();
        return { kind: 'unary', op: t.op, arg };
      } finally {
        leaveDepth();
      }
    }
    return parsePower();
  };

  const parsePower = (): AstNode => {
    const base = parsePrimary();
    const t = peek();
    if (t?.type === 'op' && t.op === '^') {
      consume();
      enterDepth();
      try {
        // Right-associative exponentiation (e.g., 2^3^2 = 2^(3^2), and -x^2 handled in parseUnary)
        const exponent = parseUnary();
        return { kind: 'binary', op: '^', left: base, right: exponent };
      } finally {
        leaveDepth();
      }
    }
    return base;
  };

  const parsePrimary = (): AstNode => {
    const t = peek();
    if (!t) {
      throw new Error('Unexpected end of mathematical expression');
    }

    if (t.type === 'number') {
      consume();
      return { kind: 'num', value: t.value };
    }

    if (t.type === 'ident') {
      consume();
      if (peek()?.type === 'lparen') {
        if (!Object.hasOwn(FUNCTIONS, t.name)) {
          throw new Error(`Unsupported math function "${t.name}"`);
        }
        consume(); // '('
        enterDepth();
        try {
          const args: AstNode[] = [];
          if (peek()?.type !== 'rparen') {
            args.push(parseExpression());
            while (peek()?.type === 'comma') {
              consume();
              args.push(parseExpression());
            }
          }
          if (peek()?.type !== 'rparen') {
            throw new Error(`Missing closing parenthesis for "${t.name}(...)"`);
          }
          consume(); // ')'
          return { kind: 'call', fnName: t.name, args };
        } finally {
          leaveDepth();
        }
      }
      return { kind: 'var', name: t.name };
    }

    if (t.type === 'lparen') {
      consume();
      enterDepth();
      try {
        const inner = parseExpression();
        if (peek()?.type !== 'rparen') {
          throw new Error('Missing closing parenthesis ")"');
        }
        consume();
        return inner;
      } finally {
        leaveDepth();
      }
    }

    throw new Error('Unexpected token in mathematical expression');
  };

  const ast = parseExpression();
  if (pos < tokens.length) {
    throw new Error('Trailing unexpected tokens in mathematical expression');
  }
  return ast;
}

function evalAst(node: AstNode, variables: Readonly<Record<string, number>>): number {
  switch (node.kind) {
    case 'num':
      return node.value;
    case 'var': {
      if (Object.hasOwn(variables, node.name)) return variables[node.name]!;
      if (Object.hasOwn(CONSTANTS, node.name)) return CONSTANTS[node.name]!;
      throw new Error(`Unknown variable "${node.name}"`);
    }
    case 'unary': {
      const val = evalAst(node.arg, variables);
      return node.op === '-' ? -val : val;
    }
    case 'binary': {
      const l = evalAst(node.left, variables);
      const r = evalAst(node.right, variables);
      switch (node.op) {
        case '+':
          return l + r;
        case '-':
          return l - r;
        case '*':
          return l * r;
        case '/':
          return r === 0 ? Number.NaN : l / r;
        case '^':
          return Math.pow(l, r);
      }
    }
    case 'call': {
      const fn = Object.hasOwn(FUNCTIONS, node.fnName) ? FUNCTIONS[node.fnName] : undefined;
      if (!fn) {
        throw new Error(`Unsupported function "${node.fnName}"`);
      }
      const args = node.args.map((arg) => evalAst(arg, variables));
      return fn(...args);
    }
  }
}

export type CompiledMathExpression = (variables: Readonly<Record<string, number>>) => number;

/**
 * Compiles a safe mathematical expression string into a fast pure evaluator function.
 */
export function compileMathExpression(expression: string): CompiledMathExpression {
  const trimmed = expression.trim();
  if (!trimmed) {
    throw new Error('Math expression must not be empty');
  }
  if (trimmed.length > MAX_MATH_EXPRESSION_LENGTH) {
    throw new Error(`Math expression exceeds maximum length (${MAX_MATH_EXPRESSION_LENGTH})`);
  }
  // Strip leading `y =` or `f(x) =` if an LLM emits an equation prefix
  const cleaned = trimmed.replace(/^(?:y|f\s*\(\s*x\s*\))\s*=\s*/i, '');
  const tokens = tokenizeMathExpression(cleaned);
  const ast = parseTokensToAst(tokens);
  return (variables) => evalAst(ast, variables);
}

/**
 * Convenience one-shot evaluation of a safe mathematical expression.
 */
export function evaluateMathExpression(
  expression: string,
  variables: Readonly<Record<string, number>> = {},
): number {
  const compiled = compileMathExpression(expression);
  return compiled(variables);
}

/**
 * Samples a mathematical expression over `xDomain` with slider `variables`.
 * Returns `null` entries at discontinuities / NaN / infinite values so SVG path builders
 * cleanly break curves rather than drawing vertical artifacts.
 */
export function sampleFunctionSeries(
  expression: string,
  xDomain: readonly [number, number],
  variables: Readonly<Record<string, number>> = {},
  sampleCount = 140,
): Array<[number, number] | null> {
  const [xMin, xMax] = xDomain;
  if (!Number.isFinite(xMin) || !Number.isFinite(xMax) || xMax <= xMin) {
    return [];
  }

  let compiled: CompiledMathExpression;
  try {
    compiled = compileMathExpression(expression);
  } catch {
    return [];
  }

  const steps = Math.max(2, Math.min(400, sampleCount));
  const dx = (xMax - xMin) / (steps - 1);
  const results: Array<[number, number] | null> = [];

  for (let i = 0; i < steps; i += 1) {
    const x = xMin + i * dx;
    try {
      const y = compiled({ ...variables, x });
      if (Number.isFinite(y) && Math.abs(y) < 1e6) {
        results.push([x, y]);
      } else {
        results.push(null);
      }
    } catch {
      results.push(null);
    }
  }

  return results;
}

import { compile, parse, type EvalFunction } from 'mathjs';

const extraMathFns: Record<string, unknown> = {
  ln: (x: number) => Math.log(x),
  lg: (x: number) => Math.log10(x),
  log10: (x: number) => Math.log10(x),
  log2: (x: number) => Math.log2(x),
  arcsin: (x: number) => Math.asin(x),
  arccos: (x: number) => Math.acos(x),
  arctan: (x: number) => Math.atan(x),
  arcsinh: (x: number) => Math.asinh(x),
  arccosh: (x: number) => Math.acosh(x),
  arctanh: (x: number) => Math.atanh(x),
  csc: (x: number) => 1 / Math.sin(x),
  sec: (x: number) => 1 / Math.cos(x),
  cot: (x: number) => 1 / Math.tan(x),
  sgn: (x: number) => Math.sign(x),
  sinc: (x: number) => (Math.abs(x) < 1e-12 ? 1 : Math.sin(x) / x),
  rad: (deg: number) => (deg * Math.PI) / 180,
  deg: (rad: number) => (rad * 180) / Math.PI,
  mod: (a: number, b: number) => ((a % b) + b) % b,
  nCr: (n: number, r: number) => {
    if (r < 0 || r > n || !Number.isInteger(n) || !Number.isInteger(r)) return NaN;
    let res = 1;
    for (let i = 1; i <= Math.min(r, n - r); i++) {
      res = (res * (n - i + 1)) / i;
    }
    return Math.round(res);
  },
  nPr: (n: number, r: number) => {
    if (r < 0 || r > n || !Number.isInteger(n) || !Number.isInteger(r)) return NaN;
    let res = 1;
    for (let i = 0; i < r; i++) res *= n - i;
    return res;
  },
};

export function normalizeMathText(input: string): string {
  let s = input.trim();
  // Replace Unicode math characters with standard ASCII math syntax
  s = s
    .replace(/π/g, 'pi')
    .replace(/θ/g, 'theta')
    .replace(/ϕ|φ/g, 'phi')
    .replace(/τ/g, '(2*pi)')
    .replace(/×|·/g, '*')
    .replace(/÷/g, '/')
    .replace(/−|–/g, '-')
    .replace(/²/g, '^2')
    .replace(/³/g, '^3')
    .replace(/⁴/g, '^4')
    .replace(/√\(/g, 'sqrt(')
    .replace(/√([a-zA-Z0-9_.]+)/g, 'sqrt($1)')
    .replace(/≤/g, '<=')
    .replace(/≥/g, '>=')
    .replace(/≠/g, '!=')
    .replace(/°/g, '*pi/180');

  // Support |expr| absolute value notation cleanly when non-nested
  s = s.replace(/\|([^|]+)\|/g, 'abs($1)');

  // Replace e^... and standard constants safely; mathjs handles implicit multiplication well
  // Fix common cases like `2pi` -> `2*pi`, `xsin(x)` is left to user, `2x` works in mathjs
  return s;
}

const compiledCache = new Map<string, EvalFunction>();

export function compileMathExpr(rawExpr: string): EvalFunction {
  const norm = normalizeMathText(rawExpr);
  const cached = compiledCache.get(norm);
  if (cached) return cached;

  const fn = compile(norm);
  if (compiledCache.size > 400) {
    const firstKey = compiledCache.keys().next().value;
    if (firstKey !== undefined) compiledCache.delete(firstKey);
  }
  compiledCache.set(norm, fn);
  return fn;
}

export function isValidMathExpr(rawExpr: string): boolean {
  const trimmed = rawExpr.trim();
  if (!trimmed) return false;
  try {
    compileMathExpr(trimmed);
    return true;
  } catch {
    return false;
  }
}

export function matchSingleCommandCall(
  input: string,
): { cmd: string; argsRaw: string } | null {
  const m = input.trim().match(/^([a-zA-Z_]\w*)\(([\s\S]*)\)$/);
  if (!m) return null;
  const trimmed = input.trim();
  const openIdx = trimmed.indexOf('(');
  let depth = 0;
  for (let i = openIdx; i < trimmed.length; i++) {
    const ch = trimmed[i];
    if (ch === '(') depth++;
    else if (ch === ')') {
      depth--;
      if (depth === 0 && i < trimmed.length - 1) {
        return null;
      }
      if (depth < 0) return null;
    }
  }
  if (depth !== 0) return null;
  return { cmd: m[1], argsRaw: m[2] };
}

export function createBaseScope(
  vars: Record<string, number> = {},
  fns: Record<string, (...args: number[]) => number> = {},
): Record<string, unknown> {
  return {
    ...extraMathFns,
    pi: Math.PI,
    e: Math.E,
    ...vars,
    ...fns,
  };
}

export function evalNumeric(
  expr: string,
  scope: Record<string, unknown> = createBaseScope(),
): number {
  try {
    const fn = compileMathExpr(expr);
    const val = fn.evaluate(scope);
    if (typeof val === 'number') return Number.isFinite(val) ? val : NaN;
    if (val && typeof val === 'object' && 're' in val && 'im' in val) {
      const c = val as { re: number; im: number };
      return Math.abs(c.im) < 1e-10 ? c.re : NaN;
    }
    const num = Number(val);
    return Number.isFinite(num) ? num : NaN;
  } catch {
    return NaN;
  }
}

export function makeScalarEvaluator(
  expr: string,
  varName: string,
  baseScope: Record<string, unknown>,
): (x: number) => number {
  let compiled: EvalFunction;
  try {
    compiled = compileMathExpr(expr);
  } catch {
    return () => NaN;
  }
  const localScope: Record<string, unknown> = { ...baseScope };
  return (v: number) => {
    localScope[varName] = v;
    try {
      const val = compiled.evaluate(localScope);
      if (typeof val === 'number') return Number.isFinite(val) ? val : NaN;
      if (val && typeof val === 'object' && 're' in val && 'im' in val) {
        const c = val as { re: number; im: number };
        return Math.abs(c.im) < 1e-10 ? c.re : NaN;
      }
      return NaN;
    } catch {
      return NaN;
    }
  };
}

export function make2VarEvaluator(
  expr: string,
  var1: string,
  var2: string,
  baseScope: Record<string, unknown>,
): (a: number, b: number) => number {
  let compiled: EvalFunction;
  try {
    compiled = compileMathExpr(expr);
  } catch {
    return () => NaN;
  }
  const localScope: Record<string, unknown> = { ...baseScope };
  return (a: number, b: number) => {
    localScope[var1] = a;
    localScope[var2] = b;
    try {
      const val = compiled.evaluate(localScope);
      if (typeof val === 'number') return Number.isFinite(val) ? val : NaN;
      if (val && typeof val === 'object' && 're' in val && 'im' in val) {
        const c = val as { re: number; im: number };
        return Math.abs(c.im) < 1e-10 ? c.re : NaN;
      }
      return NaN;
    } catch {
      return NaN;
    }
  };
}

export function exprToLatex(rawExpr: string): string {
  try {
    const norm = normalizeMathText(rawExpr);
    const node = parse(norm);
    return node.toTex({ parenthesis: 'auto', implicit: 'hide' });
  } catch {
    return rawExpr;
  }
}

export function numericDerivative(fn: (x: number) => number, x: number, h = 1e-5): number {
  const f1 = fn(x + h);
  const f2 = fn(x - h);
  if (!Number.isFinite(f1) || !Number.isFinite(f2)) return NaN;
  return (f1 - f2) / (2 * h);
}

export function numericSecondDerivative(fn: (x: number) => number, x: number, h = 1e-4): number {
  const fp = fn(x + h);
  const f0 = fn(x);
  const fm = fn(x - h);
  if (!Number.isFinite(fp) || !Number.isFinite(f0) || !Number.isFinite(fm)) return NaN;
  return (fp - 2 * f0 + fm) / (h * h);
}

export function simpsonIntegral(
  fn: (x: number) => number,
  a: number,
  b: number,
  subdivisions = 200,
): number {
  if (!Number.isFinite(a) || !Number.isFinite(b)) return NaN;
  if (Math.abs(b - a) < 1e-12) return 0;
  const sign = b < a ? -1 : 1;
  const lo = Math.min(a, b);
  const hi = Math.max(a, b);
  const n = subdivisions % 2 === 0 ? subdivisions : subdivisions + 1;
  const h = (hi - lo) / n;
  let sum = 0;
  for (let i = 0; i <= n; i++) {
    const x = lo + i * h;
    const y = fn(x);
    if (!Number.isFinite(y)) continue;
    const weight = i === 0 || i === n ? 1 : i % 2 === 1 ? 4 : 2;
    sum += weight * y;
  }
  return sign * (sum * h) / 3;
}

export function refineRootBisect(
  fn: (x: number) => number,
  x0: number,
  x1: number,
  tol = 1e-9,
): number {
  let a = x0;
  let b = x1;
  let fa = fn(a);
  let fb = fn(b);
  if (!Number.isFinite(fa) || !Number.isFinite(fb)) return NaN;
  if (Math.abs(fa) < tol) return a;
  if (Math.abs(fb) < tol) return b;
  if (fa * fb > 0) return NaN;

  for (let i = 0; i < 48; i++) {
    const mid = 0.5 * (a + b);
    const fm = fn(mid);
    if (!Number.isFinite(fm)) return NaN;
    if (Math.abs(fm) < tol || Math.abs(b - a) < tol) return mid;
    if (fa * fm <= 0) {
      b = mid;
      fb = fm;
    } else {
      a = mid;
      fa = fm;
    }
  }
  return 0.5 * (a + b);
}

export function findRootsInRange(
  fn: (x: number) => number,
  xMin: number,
  xMax: number,
  samples = 320,
): number[] {
  const roots: number[] = [];
  const step = (xMax - xMin) / samples;
  let prevX = xMin;
  let prevY = fn(prevX);

  const pushUnique = (r: number) => {
    if (!Number.isFinite(r)) return;
    const check = fn(r);
    if (!Number.isFinite(check) || Math.abs(check) > 1e-3) return;
    if (!roots.some((existing) => Math.abs(existing - r) < 1e-4)) {
      roots.push(r);
    }
  };

  for (let i = 1; i <= samples; i++) {
    const x = xMin + i * step;
    const y = fn(x);
    if (Number.isFinite(prevY) && Number.isFinite(y)) {
      if (Math.abs(y) < 1e-7) {
        pushUnique(x);
      } else if (prevY * y < 0) {
        const r = refineRootBisect(fn, prevX, x);
        pushUnique(r);
      } else if (Math.abs(y) < Math.abs(prevY) && i < samples) {
        const nextX = x + step;
        const nextY = fn(nextX);
        // Check local touching root (like x^2 = 0)
        if (
          Number.isFinite(nextY) &&
          Math.abs(y) < 0.08 &&
          Math.sign(prevY) === Math.sign(nextY) &&
          Math.abs(y) < Math.abs(nextY)
        ) {
          // Golden-section search for minimum of |y|
          let l = prevX;
          let r = nextX;
          const phi = (Math.sqrt(5) - 1) / 2;
          for (let k = 0; k < 30; k++) {
            const m1 = r - phi * (r - l);
            const m2 = l + phi * (r - l);
            if (Math.abs(fn(m1)) < Math.abs(fn(m2))) r = m2;
            else l = m1;
          }
          const cand = 0.5 * (l + r);
          if (Math.abs(fn(cand)) < 1e-5) pushUnique(cand);
        }
      }
    }
    prevX = x;
    prevY = y;
  }

  return roots.sort((a, b) => a - b);
}

export function findExtremaInRange(
  fn: (x: number) => number,
  xMin: number,
  xMax: number,
): Array<{ x: number; y: number; type: 'min' | 'max' }> {
  const df = (x: number) => numericDerivative(fn, x);
  const criticalXs = findRootsInRange(df, xMin, xMax, 280);
  const extrema: Array<{ x: number; y: number; type: 'min' | 'max' }> = [];
  for (const cx of criticalXs) {
    const y = fn(cx);
    const d2 = numericSecondDerivative(fn, cx);
    if (Number.isFinite(y) && Number.isFinite(d2) && Math.abs(d2) > 1e-5) {
      extrema.push({ x: cx, y, type: d2 > 0 ? 'min' : 'max' });
    }
  }
  return extrema;
}

export function formatNumber(n: number, decimals = 3): string {
  if (!Number.isFinite(n)) return '정의되지 않음';
  if (Math.abs(n) < 1e-10) return '0';
  const rounded = Number(n.toFixed(decimals));
  return Object.is(rounded, -0) ? '0' : String(rounded);
}

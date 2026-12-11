import type { Vec2 } from '../types/math';

export interface RegressionResult {
  expr: string;
  latex: string;
  rSquared: number;
  coeffs: number[];
}

function solveLinearSystem(A: number[][], b: number[]): number[] | null {
  const n = A.length;
  const M = A.map((row, i) => [...row, b[i]]);

  for (let col = 0; col < n; col++) {
    let maxRow = col;
    for (let row = col + 1; row < n; row++) {
      if (Math.abs(M[row][col]) > Math.abs(M[maxRow][col])) maxRow = row;
    }
    if (Math.abs(M[maxRow][col]) < 1e-12) return null;
    [M[col], M[maxRow]] = [M[maxRow], M[col]];

    const pivot = M[col][col];
    for (let j = col; j <= n; j++) M[col][j] /= pivot;

    for (let row = 0; row < n; row++) {
      if (row === col) continue;
      const factor = M[row][col];
      for (let j = col; j <= n; j++) M[row][j] -= factor * M[col][j];
    }
  }
  return M.map((row) => row[n]);
}

function computeRSquared(points: Vec2[], pred: (x: number) => number): number {
  if (points.length === 0) return 0;
  const meanY = points.reduce((s, p) => s + p.y, 0) / points.length;
  let ssTot = 0;
  let ssRes = 0;
  for (const p of points) {
    ssTot += (p.y - meanY) ** 2;
    ssRes += (p.y - pred(p.x)) ** 2;
  }
  if (ssTot < 1e-14) return 1;
  return Math.max(0, 1 - ssRes / ssTot);
}

function fmt(n: number): string {
  const r = Number(n.toFixed(4));
  return Object.is(r, -0) ? '0' : String(r);
}

export function fitLinearRegression(points: Vec2[]): RegressionResult | null {
  if (points.length < 2) return null;
  const n = points.length;
  let sx = 0;
  let sy = 0;
  let sxx = 0;
  let sxy = 0;
  for (const p of points) {
    sx += p.x;
    sy += p.y;
    sxx += p.x * p.x;
    sxy += p.x * p.y;
  }
  const denom = n * sxx - sx * sx;
  if (Math.abs(denom) < 1e-12) return null;
  const m = (n * sxy - sx * sy) / denom;
  const b = (sy - m * sx) / n;

  const sign = b >= 0 ? '+' : '-';
  const expr = `${fmt(m)}*x ${sign} ${fmt(Math.abs(b))}`;
  const rSquared = computeRSquared(points, (x) => m * x + b);
  return {
    expr,
    latex: `${fmt(m)}x ${sign} ${fmt(Math.abs(b))}`,
    rSquared,
    coeffs: [b, m],
  };
}

export function fitPolynomialRegression(points: Vec2[], degree: number): RegressionResult | null {
  const deg = Math.max(1, Math.min(6, Math.floor(degree)));
  if (points.length <= deg) return null;

  const m = deg + 1;
  const A: number[][] = Array.from({ length: m }, () => Array(m).fill(0));
  const b: number[] = Array(m).fill(0);

  for (const p of points) {
    const powers: number[] = [1];
    for (let k = 1; k <= 2 * deg; k++) powers.push(powers[k - 1] * p.x);

    for (let r = 0; r < m; r++) {
      b[r] += p.y * powers[r];
      for (let c = 0; c < m; c++) {
        A[r][c] += powers[r + c];
      }
    }
  }

  const coeffs = solveLinearSystem(A, b);
  if (!coeffs) return null;

  const terms: string[] = [];
  for (let p = deg; p >= 0; p--) {
    const c = coeffs[p];
    if (Math.abs(c) < 1e-7 && terms.length > 0) continue;
    const absStr = fmt(Math.abs(c));
    const prefix = terms.length === 0 ? (c < 0 ? '-' : '') : c < 0 ? ' - ' : ' + ';
    if (p === 0) terms.push(`${prefix}${absStr}`);
    else if (p === 1) terms.push(`${prefix}${absStr}*x`);
    else terms.push(`${prefix}${absStr}*x^${p}`);
  }
  const expr = terms.join('') || '0';
  const rSquared = computeRSquared(points, (x) =>
    coeffs.reduce((acc, c, p) => acc + c * x ** p, 0),
  );
  return {
    expr,
    latex: expr.replace(/\*/g, ''),
    rSquared,
    coeffs,
  };
}

export function fitExponentialRegression(points: Vec2[]): RegressionResult | null {
  const positive = points.filter((p) => p.y > 0);
  if (positive.length < 2) return null;
  const logPts = positive.map((p) => ({ x: p.x, y: Math.log(p.y) }));
  const lin = fitLinearRegression(logPts);
  if (!lin) return null;
  const a = Math.exp(lin.coeffs[0]);
  const b = lin.coeffs[1];
  const expr = `${fmt(a)}*exp(${fmt(b)}*x)`;
  const rSquared = computeRSquared(positive, (x) => a * Math.exp(b * x));
  return {
    expr,
    latex: `${fmt(a)}e^{${fmt(b)}x}`,
    rSquared,
    coeffs: [a, b],
  };
}

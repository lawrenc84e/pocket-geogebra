import type { DistributionType, ProbabilityState } from '../types/math';

const G_LANCZOS = 7;
const P_LANCZOS = [
  0.99999999999980993,
  676.5203681218851,
  -1259.1392167224028,
  771.32342877765313,
  -176.61502916214059,
  12.507343278686905,
  -0.13857109526572012,
  9.9843695780195716e-6,
  1.5056327351493116e-7,
];

export function lnGamma(z: number): number {
  if (z < 0.5) {
    return Math.log(Math.PI / Math.sin(Math.PI * z)) - lnGamma(1 - z);
  }
  const zz = z - 1;
  let x = P_LANCZOS[0];
  for (let i = 1; i < G_LANCZOS + 2; i++) {
    x += P_LANCZOS[i] / (zz + i);
  }
  const t = zz + G_LANCZOS + 0.5;
  return 0.5 * Math.log(2 * Math.PI) + (zz + 0.5) * Math.log(t) - t + Math.log(x);
}

export function erf(x: number): number {
  const sign = x < 0 ? -1 : 1;
  const ax = Math.abs(x);
  const t = 1 / (1 + 0.3275911 * ax);
  const y =
    1 -
    (((((1.061405429 * t - 1.453152027) * t + 1.421413741) * t - 0.284496736) * t +
      0.254829592) *
      t) *
      Math.exp(-ax * ax);
  return sign * y;
}

export function normalPDF(x: number, mu: number, sigma: number): number {
  if (sigma <= 0) return 0;
  const z = (x - mu) / sigma;
  return Math.exp(-0.5 * z * z) / (sigma * Math.sqrt(2 * Math.PI));
}

export function normalCDF(x: number, mu: number, sigma: number): number {
  if (sigma <= 0) return x >= mu ? 1 : 0;
  return 0.5 * (1 + erf((x - mu) / (sigma * Math.SQRT2)));
}

function betaContinuedFraction(a: number, b: number, x: number): number {
  const maxIter = 200;
  const eps = 3e-14;
  const fpMin = 1e-30;
  const qab = a + b;
  const qap = a + 1;
  const qam = a - 1;
  let c = 1;
  let d = 1 - (qab * x) / qap;
  if (Math.abs(d) < fpMin) d = fpMin;
  d = 1 / d;
  let h = d;
  for (let m = 1; m <= maxIter; m++) {
    const m2 = 2 * m;
    let aa = (m * (b - m) * x) / ((qam + m2) * (a + m2));
    d = 1 + aa * d;
    if (Math.abs(d) < fpMin) d = fpMin;
    c = 1 + aa / c;
    if (Math.abs(c) < fpMin) c = fpMin;
    d = 1 / d;
    h *= d * c;
    aa = (-(a + m) * (qab + m) * x) / ((a + m2) * (qap + m2));
    d = 1 + aa * d;
    if (Math.abs(d) < fpMin) d = fpMin;
    c = 1 + aa / c;
    if (Math.abs(c) < fpMin) c = fpMin;
    d = 1 / d;
    const del = d * c;
    h *= del;
    if (Math.abs(del - 1) < eps) break;
  }
  return h;
}

export function regularizedIncompleteBeta(x: number, a: number, b: number): number {
  if (x <= 0) return 0;
  if (x >= 1) return 1;
  const bt = Math.exp(
    lnGamma(a + b) - lnGamma(a) - lnGamma(b) + a * Math.log(x) + b * Math.log(1 - x),
  );
  if (x < (a + 1) / (a + b + 2)) {
    return (bt * betaContinuedFraction(a, b, x)) / a;
  }
  return 1 - (bt * betaContinuedFraction(b, a, 1 - x)) / b;
}

export function regularizedGammaP(a: number, x: number): number {
  if (x <= 0) return 0;
  if (a <= 0) return 1;
  if (x < a + 1) {
    // Series representation
    let ap = a;
    let sum = 1 / a;
    let del = sum;
    for (let n = 1; n <= 200; n++) {
      ap += 1;
      del *= x / ap;
      sum += del;
      if (Math.abs(del) < Math.abs(sum) * 3e-14) break;
    }
    return sum * Math.exp(-x + a * Math.log(x) - lnGamma(a));
  }
  // Continued fraction for Q = 1 - P
  let b = x + 1 - a;
  let c = 1 / 1e-30;
  let d = 1 / b;
  let h = d;
  for (let i = 1; i <= 200; i++) {
    const an = -i * (i - a);
    b += 2;
    d = an * d + b;
    if (Math.abs(d) < 1e-30) d = 1e-30;
    c = b + an / c;
    if (Math.abs(c) < 1e-30) c = 1e-30;
    d = 1 / d;
    const del = d * c;
    h *= del;
    if (Math.abs(del - 1) < 3e-14) break;
  }
  return 1 - Math.exp(-x + a * Math.log(x) - lnGamma(a)) * h;
}

export function studentTPDF(t: number, df: number): number {
  const v = Math.max(1, df);
  return (
    Math.exp(lnGamma((v + 1) / 2) - lnGamma(v / 2)) /
    (Math.sqrt(v * Math.PI) * (1 + (t * t) / v) ** ((v + 1) / 2))
  );
}

export function studentTCDF(t: number, df: number): number {
  const v = Math.max(1, df);
  const x = v / (v + t * t);
  const ib = regularizedIncompleteBeta(x, v / 2, 0.5);
  return t >= 0 ? 1 - 0.5 * ib : 0.5 * ib;
}

export function chiSquarePDF(x: number, k: number): number {
  if (x <= 0 || k <= 0) return 0;
  return Math.exp(((k / 2 - 1) * Math.log(x)) - x / 2 - (k / 2) * Math.log(2) - lnGamma(k / 2));
}

export function chiSquareCDF(x: number, k: number): number {
  if (x <= 0 || k <= 0) return 0;
  return regularizedGammaP(k / 2, x / 2);
}

export function fisherFPDF(x: number, d1: number, d2: number): number {
  if (x <= 0 || d1 <= 0 || d2 <= 0) return 0;
  const num = Math.exp(
    (d1 / 2) * Math.log(d1 * x) + (d2 / 2) * Math.log(d2) - ((d1 + d2) / 2) * Math.log(d1 * x + d2),
  );
  const beta = Math.exp(lnGamma(d1 / 2) + lnGamma(d2 / 2) - lnGamma((d1 + d2) / 2));
  return num / (x * beta);
}

export function fisherFCDF(x: number, d1: number, d2: number): number {
  if (x <= 0 || d1 <= 0 || d2 <= 0) return 0;
  return regularizedIncompleteBeta((d1 * x) / (d1 * x + d2), d1 / 2, d2 / 2);
}

export function binomialPMF(k: number, n: number, p: number): number {
  if (!Number.isInteger(k) || k < 0 || k > n || p < 0 || p > 1) return 0;
  if (p === 0) return k === 0 ? 1 : 0;
  if (p === 1) return k === n ? 1 : 0;
  const logComb = lnGamma(n + 1) - lnGamma(k + 1) - lnGamma(n - k + 1);
  return Math.exp(logComb + k * Math.log(p) + (n - k) * Math.log(1 - p));
}

export function poissonPMF(k: number, lambda: number): number {
  if (!Number.isInteger(k) || k < 0 || lambda <= 0) return 0;
  return Math.exp(k * Math.log(lambda) - lambda - lnGamma(k + 1));
}

export interface DistMeta {
  label: string;
  discrete: boolean;
  paramFields: Array<{ key: string; label: string; min?: number; max?: number; step: number; defaultVal: number }>;
}

export const DISTRIBUTIONS: Record<DistributionType, DistMeta> = {
  normal: {
    label: '정규 분포 Normal(μ, σ)',
    discrete: false,
    paramFields: [
      { key: 'mu', label: '평균 μ', step: 0.1, defaultVal: 0 },
      { key: 'sigma', label: '표준편차 σ', min: 0.05, step: 0.1, defaultVal: 1 },
    ],
  },
  studentT: {
    label: 't-분포 Student(ν)',
    discrete: false,
    paramFields: [{ key: 'df', label: '자유도 ν', min: 1, step: 1, defaultVal: 5 }],
  },
  chiSquare: {
    label: '카이제곱 분포 χ²(k)',
    discrete: false,
    paramFields: [{ key: 'k', label: '자유도 k', min: 1, step: 1, defaultVal: 4 }],
  },
  fisherF: {
    label: 'F-분포 F(d₁, d₂)',
    discrete: false,
    paramFields: [
      { key: 'd1', label: '자유도 d₁', min: 1, step: 1, defaultVal: 5 },
      { key: 'd2', label: '자유도 d₂', min: 1, step: 1, defaultVal: 10 },
    ],
  },
  exponential: {
    label: '지수 분포 Exp(λ)',
    discrete: false,
    paramFields: [{ key: 'lambda', label: '비율 λ', min: 0.05, step: 0.1, defaultVal: 1 }],
  },
  uniform: {
    label: '연속균등 분포 U(a, b)',
    discrete: false,
    paramFields: [
      { key: 'a', label: '최소 a', step: 0.5, defaultVal: 0 },
      { key: 'b', label: '최대 b', step: 0.5, defaultVal: 4 },
    ],
  },
  binomial: {
    label: '이항 분포 Bin(n, p)',
    discrete: true,
    paramFields: [
      { key: 'n', label: '시행 횟수 n', min: 1, max: 120, step: 1, defaultVal: 20 },
      { key: 'p', label: '성공 확률 p', min: 0.01, max: 0.99, step: 0.05, defaultVal: 0.5 },
    ],
  },
  poisson: {
    label: '포아송 분포 Pois(λ)',
    discrete: true,
    paramFields: [{ key: 'lambda', label: '평균 λ', min: 0.2, max: 60, step: 0.5, defaultVal: 5 }],
  },
};

export function distDensity(dist: DistributionType, params: Record<string, number>, x: number): number {
  switch (dist) {
    case 'normal':
      return normalPDF(x, params.mu ?? 0, params.sigma ?? 1);
    case 'studentT':
      return studentTPDF(x, params.df ?? 5);
    case 'chiSquare':
      return chiSquarePDF(x, params.k ?? 4);
    case 'fisherF':
      return fisherFPDF(x, params.d1 ?? 5, params.d2 ?? 10);
    case 'exponential': {
      const l = Math.max(0.01, params.lambda ?? 1);
      return x < 0 ? 0 : l * Math.exp(-l * x);
    }
    case 'uniform': {
      const a = params.a ?? 0;
      const b = Math.max(a + 0.01, params.b ?? 4);
      return x >= a && x <= b ? 1 / (b - a) : 0;
    }
    case 'binomial':
      return binomialPMF(Math.round(x), Math.round(params.n ?? 20), params.p ?? 0.5);
    case 'poisson':
      return poissonPMF(Math.round(x), params.lambda ?? 5);
  }
}

export function distCDF(dist: DistributionType, params: Record<string, number>, x: number): number {
  switch (dist) {
    case 'normal':
      return normalCDF(x, params.mu ?? 0, params.sigma ?? 1);
    case 'studentT':
      return studentTCDF(x, params.df ?? 5);
    case 'chiSquare':
      return chiSquareCDF(x, params.k ?? 4);
    case 'fisherF':
      return fisherFCDF(x, params.d1 ?? 5, params.d2 ?? 10);
    case 'exponential': {
      const l = Math.max(0.01, params.lambda ?? 1);
      return x <= 0 ? 0 : 1 - Math.exp(-l * x);
    }
    case 'uniform': {
      const a = params.a ?? 0;
      const b = Math.max(a + 0.01, params.b ?? 4);
      if (x <= a) return 0;
      if (x >= b) return 1;
      return (x - a) / (b - a);
    }
    case 'binomial': {
      const n = Math.round(params.n ?? 20);
      const p = params.p ?? 0.5;
      const kMax = Math.floor(x);
      let s = 0;
      for (let k = 0; k <= Math.min(n, kMax); k++) s += binomialPMF(k, n, p);
      return Math.min(1, s);
    }
    case 'poisson': {
      const l = params.lambda ?? 5;
      const kMax = Math.floor(x);
      let s = 0;
      for (let k = 0; k <= kMax; k++) s += poissonPMF(k, l);
      return Math.min(1, s);
    }
  }
}

export function distDomain(dist: DistributionType, params: Record<string, number>): { xMin: number; xMax: number; mean: number; sd: number } {
  switch (dist) {
    case 'normal': {
      const mu = params.mu ?? 0;
      const sigma = Math.max(0.05, params.sigma ?? 1);
      return { xMin: mu - 4 * sigma, xMax: mu + 4 * sigma, mean: mu, sd: sigma };
    }
    case 'studentT': {
      const v = Math.max(1, params.df ?? 5);
      return { xMin: -5, xMax: 5, mean: 0, sd: v > 2 ? Math.sqrt(v / (v - 2)) : Infinity };
    }
    case 'chiSquare': {
      const k = Math.max(1, params.k ?? 4);
      const sd = Math.sqrt(2 * k);
      return { xMin: 0, xMax: Math.max(10, k + 4 * sd), mean: k, sd };
    }
    case 'fisherF': {
      const d1 = Math.max(1, params.d1 ?? 5);
      const d2 = Math.max(1, params.d2 ?? 10);
      const mean = d2 > 2 ? d2 / (d2 - 2) : 1.5;
      return { xMin: 0, xMax: Math.max(5, mean * 4), mean, sd: NaN };
    }
    case 'exponential': {
      const l = Math.max(0.05, params.lambda ?? 1);
      return { xMin: 0, xMax: 6 / l, mean: 1 / l, sd: 1 / l };
    }
    case 'uniform': {
      const a = params.a ?? 0;
      const b = Math.max(a + 0.1, params.b ?? 4);
      const pad = (b - a) * 0.25;
      return { xMin: a - pad, xMax: b + pad, mean: (a + b) / 2, sd: (b - a) / Math.sqrt(12) };
    }
    case 'binomial': {
      const n = Math.round(params.n ?? 20);
      const p = params.p ?? 0.5;
      return { xMin: 0, xMax: n, mean: n * p, sd: Math.sqrt(n * p * (1 - p)) };
    }
    case 'poisson': {
      const l = Math.max(0.2, params.lambda ?? 5);
      return { xMin: 0, xMax: Math.ceil(l + 4 * Math.sqrt(l) + 3), mean: l, sd: Math.sqrt(l) };
    }
  }
}

export function computeProbability(state: ProbabilityState): number {
  const { distribution: dist, params, tailMode, lower, upper } = state;
  const isDiscrete = DISTRIBUTIONS[dist].discrete;

  if (tailMode === 'left') {
    return distCDF(dist, params, upper);
  }
  if (tailMode === 'right') {
    return isDiscrete
      ? Math.max(0, 1 - distCDF(dist, params, lower - 1))
      : Math.max(0, 1 - distCDF(dist, params, lower));
  }
  if (tailMode === 'interval') {
    const lo = Math.min(lower, upper);
    const hi = Math.max(lower, upper);
    return isDiscrete
      ? Math.max(0, distCDF(dist, params, hi) - distCDF(dist, params, lo - 1))
      : Math.max(0, distCDF(dist, params, hi) - distCDF(dist, params, lo));
  }
  // twoTailed: P(X <= lo) + P(X >= hi)
  const lo = Math.min(lower, upper);
  const hi = Math.max(lower, upper);
  const pLeft = distCDF(dist, params, lo);
  const pRight = isDiscrete
    ? Math.max(0, 1 - distCDF(dist, params, hi - 1))
    : Math.max(0, 1 - distCDF(dist, params, hi));
  return Math.min(1, pLeft + pRight);
}

export function inverseCDF(dist: DistributionType, params: Record<string, number>, pTarget: number): number {
  const p = Math.max(1e-6, Math.min(1 - 1e-6, pTarget));
  const dom = distDomain(dist, params);
  let lo = dist === 'normal' || dist === 'studentT' ? dom.xMin - 10 : dom.xMin;
  let hi = dom.xMax + 20;
  for (let i = 0; i < 60; i++) {
    const mid = 0.5 * (lo + hi);
    if (distCDF(dist, params, mid) < p) lo = mid;
    else hi = mid;
  }
  return 0.5 * (lo + hi);
}

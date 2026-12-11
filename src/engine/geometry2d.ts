import type { CircleObject, LineObject, Vec2 } from '../types/math';
import { findRootsInRange, numericDerivative } from './expression';

export interface LineEquation {
  a: number;
  b: number;
  c: number; // a*x + b*y + c = 0
}

export function distance2D(p1: Vec2, p2: Vec2): number {
  return Math.hypot(p2.x - p1.x, p2.y - p1.y);
}

export function midpoint2D(p1: Vec2, p2: Vec2): Vec2 {
  return { x: (p1.x + p2.x) * 0.5, y: (p1.y + p2.y) * 0.5 };
}

export function normalizeLine(a: number, b: number, c: number): LineEquation {
  const len = Math.hypot(a, b);
  if (len < 1e-12) return { a: 0, b: 0, c: 0 };
  return { a: a / len, b: b / len, c: c / len };
}

export function lineFromTwoPoints(p1: Vec2, p2: Vec2): LineEquation {
  const a = p1.y - p2.y;
  const b = p2.x - p1.x;
  const c = p1.x * p2.y - p2.x * p1.y;
  return normalizeLine(a, b, c);
}

export function perpendicularLineThrough(pt: Vec2, line: LineEquation): LineEquation {
  // Normal to (a, b) is (-b, a)
  const a = -line.b;
  const b = line.a;
  const c = -(a * pt.x + b * pt.y);
  return normalizeLine(a, b, c);
}

export function parallelLineThrough(pt: Vec2, line: LineEquation): LineEquation {
  const a = line.a;
  const b = line.b;
  const c = -(a * pt.x + b * pt.y);
  return normalizeLine(a, b, c);
}

export function perpBisectorFromPoints(p1: Vec2, p2: Vec2): { eq: LineEquation; mid: Vec2; dir: Vec2 } {
  const mid = midpoint2D(p1, p2);
  const dx = p2.x - p1.x;
  const dy = p2.y - p1.y;
  const dir = { x: -dy, y: dx };
  const eq = lineFromTwoPoints(mid, { x: mid.x + dir.x, y: mid.y + dir.y });
  return { eq, mid, dir };
}

export function angleBisectorFromPoints(a: Vec2, b: Vec2, c: Vec2): { eq: LineEquation; dir: Vec2 } {
  const u = { x: a.x - b.x, y: a.y - b.y };
  const v = { x: c.x - b.x, y: c.y - b.y };
  const lu = Math.hypot(u.x, u.y);
  const lv = Math.hypot(v.x, v.y);
  if (lu < 1e-12 || lv < 1e-12) return { eq: { a: 0, b: 0, c: 0 }, dir: { x: 1, y: 0 } };
  let dx = u.x / lu + v.x / lv;
  let dy = u.y / lu + v.y / lv;
  if (Math.hypot(dx, dy) < 1e-10) {
    // 180 deg straight angle -> perpendicular to AB
    dx = -u.y / lu;
    dy = u.x / lu;
  }
  const eq = lineFromTwoPoints(b, { x: b.x + dx, y: b.y + dy });
  return { eq, dir: { x: dx, y: dy } };
}

export function circleFromThreePoints(
  p1: Vec2,
  p2: Vec2,
  p3: Vec2,
): { cx: number; cy: number; r: number } | null {
  const d = 2 * (p1.x * (p2.y - p3.y) + p2.x * (p3.y - p1.y) + p3.x * (p1.y - p2.y));
  if (Math.abs(d) < 1e-10) return null;
  const p1Sq = p1.x * p1.x + p1.y * p1.y;
  const p2Sq = p2.x * p2.x + p2.y * p2.y;
  const p3Sq = p3.x * p3.x + p3.y * p3.y;
  const cx = (p1Sq * (p2.y - p3.y) + p2Sq * (p3.y - p1.y) + p3Sq * (p1.y - p2.y)) / d;
  const cy = (p1Sq * (p3.x - p2.x) + p2Sq * (p1.x - p3.x) + p3Sq * (p2.x - p1.x)) / d;
  const r = distance2D({ x: cx, y: cy }, p1);
  return { cx, cy, r };
}

export function isPointWithinLineBounds(pt: Vec2, line: Pick<LineObject, 'subKind' | 'p1' | 'p2'>): boolean {
  if ((line.subKind === 'segment' || line.subKind === 'vector' || line.subKind === 'ray') && line.p1 && line.p2) {
    const dx = line.p2.x - line.p1.x;
    const dy = line.p2.y - line.p1.y;
    const lenSq = dx * dx + dy * dy;
    if (lenSq < 1e-14) return false;
    const t = ((pt.x - line.p1.x) * dx + (pt.y - line.p1.y) * dy) / lenSq;
    if (line.subKind === 'ray') return t >= -1e-6;
    return t >= -1e-6 && t <= 1 + 1e-6;
  }
  return true;
}

export function intersectLineLine(
  l1: Pick<LineObject, 'a' | 'b' | 'c' | 'subKind' | 'p1' | 'p2'>,
  l2: Pick<LineObject, 'a' | 'b' | 'c' | 'subKind' | 'p1' | 'p2'>,
): Vec2[] {
  const det = l1.a * l2.b - l2.a * l1.b;
  if (Math.abs(det) < 1e-10) return [];
  const x = (l1.b * l2.c - l2.b * l1.c) / det;
  const y = (l2.a * l1.c - l1.a * l2.c) / det;
  const pt = { x, y };
  if (!isPointWithinLineBounds(pt, l1) || !isPointWithinLineBounds(pt, l2)) return [];
  return [pt];
}

export function intersectLineCircle(
  line: Pick<LineObject, 'a' | 'b' | 'c' | 'subKind' | 'p1' | 'p2'>,
  circle: Pick<CircleObject, 'cx' | 'cy' | 'r'>,
): Vec2[] {
  const norm = Math.hypot(line.a, line.b);
  if (norm < 1e-12 || circle.r < 0) return [];
  const a = line.a / norm;
  const b = line.b / norm;
  const c = line.c / norm;

  const signedDist = a * circle.cx + b * circle.cy + c;
  const closestX = circle.cx - a * signedDist;
  const closestY = circle.cy - b * signedDist;

  const d = Math.abs(signedDist);
  if (d > circle.r + 1e-7) return [];
  if (Math.abs(d - circle.r) <= 1e-7) {
    const pt = { x: closestX, y: closestY };
    return isPointWithinLineBounds(pt, line) ? [pt] : [];
  }

  const h = Math.sqrt(Math.max(0, circle.r * circle.r - d * d));
  const tx = -b;
  const ty = a;
  const pts = [
    { x: closestX + tx * h, y: closestY + ty * h },
    { x: closestX - tx * h, y: closestY - ty * h },
  ];
  return pts.filter((pt) => isPointWithinLineBounds(pt, line));
}

export function intersectCircleCircle(
  c1: Pick<CircleObject, 'cx' | 'cy' | 'r'>,
  c2: Pick<CircleObject, 'cx' | 'cy' | 'r'>,
): Vec2[] {
  const dx = c2.cx - c1.cx;
  const dy = c2.cy - c1.cy;
  const d = Math.hypot(dx, dy);
  if (d < 1e-10) return [];
  if (d > c1.r + c2.r + 1e-7 || d < Math.abs(c1.r - c2.r) - 1e-7) return [];

  const a = (c1.r * c1.r - c2.r * c2.r + d * d) / (2 * d);
  const hSq = c1.r * c1.r - a * a;
  const h = hSq > 0 ? Math.sqrt(hSq) : 0;

  const xm = c1.cx + (a * dx) / d;
  const ym = c1.cy + (a * dy) / d;
  if (h < 1e-7) return [{ x: xm, y: ym }];

  const rx = (-dy * h) / d;
  const ry = (dx * h) / d;
  return [
    { x: xm + rx, y: ym + ry },
    { x: xm - rx, y: ym - ry },
  ];
}

export function intersectFunctions(
  f1: (x: number) => number,
  f2: (x: number) => number,
  xMin = -25,
  xMax = 25,
): Vec2[] {
  const roots = findRootsInRange((x) => f1(x) - f2(x), xMin, xMax, 450);
  return roots
    .map((x) => ({ x, y: f1(x) }))
    .filter((pt) => Number.isFinite(pt.y));
}

export function intersectFunctionLine(
  fn: (x: number) => number,
  line: Pick<LineObject, 'a' | 'b' | 'c' | 'subKind' | 'p1' | 'p2'>,
  xMin = -25,
  xMax = 25,
): Vec2[] {
  if (Math.abs(line.b) < 1e-9) {
    // Vertical line x = -c/a
    if (Math.abs(line.a) < 1e-12) return [];
    const x = -line.c / line.a;
    const y = fn(x);
    if (!Number.isFinite(y)) return [];
    const pt = { x, y };
    return isPointWithinLineBounds(pt, line) ? [pt] : [];
  }
  const lineFn = (x: number) => -(line.a * x + line.c) / line.b;
  const pts = intersectFunctions(fn, lineFn, xMin, xMax);
  return pts.filter((pt) => isPointWithinLineBounds(pt, line));
}

export function intersectFunctionCircle(
  fn: (x: number) => number,
  circle: Pick<CircleObject, 'cx' | 'cy' | 'r'>,
): Vec2[] {
  const xMin = circle.cx - circle.r - 0.1;
  const xMax = circle.cx + circle.r + 0.1;
  const roots = findRootsInRange(
    (x) => {
      const y = fn(x);
      if (!Number.isFinite(y)) return NaN;
      return (x - circle.cx) ** 2 + (y - circle.cy) ** 2 - circle.r ** 2;
    },
    xMin,
    xMax,
    400,
  );
  return roots
    .map((x) => ({ x, y: fn(x) }))
    .filter((pt) => Number.isFinite(pt.y));
}

export function closestPointOnLine(
  pt: Vec2,
  line: Pick<LineObject, 'a' | 'b' | 'c' | 'subKind' | 'p1' | 'p2'>,
): { pt: Vec2; param: number } {
  if ((line.subKind === 'segment' || line.subKind === 'vector' || line.subKind === 'ray') && line.p1 && line.p2) {
    const dx = line.p2.x - line.p1.x;
    const dy = line.p2.y - line.p1.y;
    const lenSq = dx * dx + dy * dy;
    if (lenSq < 1e-12) return { pt: { ...line.p1 }, param: 0 };
    let t = ((pt.x - line.p1.x) * dx + (pt.y - line.p1.y) * dy) / lenSq;
    if (line.subKind === 'ray') t = Math.max(0, t);
    else t = Math.max(0, Math.min(1, t));
    return {
      pt: { x: line.p1.x + t * dx, y: line.p1.y + t * dy },
      param: t,
    };
  }
  const eq = normalizeLine(line.a, line.b, line.c);
  const denom = eq.a * eq.a + eq.b * eq.b;
  if (denom < 1e-12) return { pt, param: 0 };
  const p0 = { x: -eq.a * eq.c, y: -eq.b * eq.c };
  const dir = { x: -eq.b, y: eq.a };
  const signed = eq.a * pt.x + eq.b * pt.y + eq.c;
  const proj = { x: pt.x - eq.a * signed, y: pt.y - eq.b * signed };
  const param = (proj.x - p0.x) * dir.x + (proj.y - p0.y) * dir.y;
  return { pt: proj, param };
}

export function pointOnInfiniteLineAtParam(line: LineEquation, param: number): Vec2 {
  const eq = normalizeLine(line.a, line.b, line.c);
  if (eq.a === 0 && eq.b === 0) return { x: NaN, y: NaN };
  return {
    x: -eq.a * eq.c + param * -eq.b,
    y: -eq.b * eq.c + param * eq.a,
  };
}

export function tangentLinesPointToCircle(pt: Vec2, circle: Pick<CircleObject, 'cx' | 'cy' | 'r'>): LineEquation[] {
  const dx = pt.x - circle.cx;
  const dy = pt.y - circle.cy;
  const d = Math.hypot(dx, dy);
  if (d < circle.r - 1e-6 || circle.r < 1e-9) return [];

  if (Math.abs(d - circle.r) <= 1e-6) {
    // Point on circle: tangent is perpendicular to radius
    return [normalizeLine(dx, dy, -(dx * pt.x + dy * pt.y))];
  }

  const baseAngle = Math.atan2(dy, dx);
  const alpha = Math.acos(circle.r / d);
  const t1 = {
    x: circle.cx + circle.r * Math.cos(baseAngle + alpha),
    y: circle.cy + circle.r * Math.sin(baseAngle + alpha),
  };
  const t2 = {
    x: circle.cx + circle.r * Math.cos(baseAngle - alpha),
    y: circle.cy + circle.r * Math.sin(baseAngle - alpha),
  };
  return [lineFromTwoPoints(pt, t1), lineFromTwoPoints(pt, t2)];
}

export function tangentLineToFunction(
  x0: number,
  fn: (x: number) => number,
): { eq: LineEquation; p1: Vec2; p2: Vec2; slope: number } | null {
  const y0 = fn(x0);
  const slope = numericDerivative(fn, x0);
  if (!Number.isFinite(y0) || !Number.isFinite(slope)) return null;
  // y - y0 = slope * (x - x0) => slope*x - y + (y0 - slope*x0) = 0
  const eq = normalizeLine(slope, -1, y0 - slope * x0);
  return {
    eq,
    p1: { x: x0, y: y0 },
    p2: { x: x0 + 1, y: y0 + slope },
    slope,
  };
}

export function reflectPointAcrossLine(pt: Vec2, line: LineEquation): Vec2 {
  const denom = line.a * line.a + line.b * line.b;
  if (denom < 1e-12) return pt;
  const d = (2 * (line.a * pt.x + line.b * pt.y + line.c)) / denom;
  return { x: pt.x - d * line.a, y: pt.y - d * line.b };
}

export function rotatePointAround(pt: Vec2, center: Vec2, angleRad: number): Vec2 {
  const cos = Math.cos(angleRad);
  const sin = Math.sin(angleRad);
  const dx = pt.x - center.x;
  const dy = pt.y - center.y;
  return {
    x: center.x + dx * cos - dy * sin,
    y: center.y + dx * sin + dy * cos,
  };
}

export function polygonArea(vertices: Vec2[]): number {
  if (vertices.length < 3) return 0;
  let sum = 0;
  for (let i = 0; i < vertices.length; i++) {
    const j = (i + 1) % vertices.length;
    sum += vertices[i].x * vertices[j].y - vertices[j].x * vertices[i].y;
  }
  return Math.abs(sum) * 0.5;
}

export function polygonPerimeter(vertices: Vec2[]): number {
  if (vertices.length < 2) return 0;
  let p = 0;
  for (let i = 0; i < vertices.length; i++) {
    p += distance2D(vertices[i], vertices[(i + 1) % vertices.length]);
  }
  return p;
}

export function measureAngleABC(
  a: Vec2,
  b: Vec2,
  c: Vec2,
): { radians: number; degrees: number; startAngle: number; sweepAngle: number } {
  const angA = Math.atan2(a.y - b.y, a.x - b.x);
  const angC = Math.atan2(c.y - b.y, c.x - b.x);
  let diff = angC - angA;
  while (diff < 0) diff += Math.PI * 2;
  while (diff >= Math.PI * 2) diff -= Math.PI * 2;
  let sweep = diff;
  let start = angA;
  if (diff > Math.PI) {
    sweep = Math.PI * 2 - diff;
    start = angC;
  }
  return {
    radians: sweep,
    degrees: (sweep * 180) / Math.PI,
    startAngle: start,
    sweepAngle: sweep,
  };
}

export function distancePointToLineEquation(pt: Vec2, eq: LineEquation): number {
  const len = Math.hypot(eq.a, eq.b);
  if (len < 1e-12) return Infinity;
  return Math.abs(eq.a * pt.x + eq.b * pt.y + eq.c) / len;
}

export function distancePointToSegment(pt: Vec2, p1: Vec2, p2: Vec2): number {
  const dx = p2.x - p1.x;
  const dy = p2.y - p1.y;
  const lenSq = dx * dx + dy * dy;
  if (lenSq < 1e-12) return distance2D(pt, p1);
  const t = Math.max(0, Math.min(1, ((pt.x - p1.x) * dx + (pt.y - p1.y) * dy) / lenSq));
  return Math.hypot(pt.x - (p1.x + t * dx), pt.y - (p1.y + t * dy));
}

export function distancePointToRay(pt: Vec2, p1: Vec2, p2: Vec2): number {
  const dx = p2.x - p1.x;
  const dy = p2.y - p1.y;
  const lenSq = dx * dx + dy * dy;
  if (lenSq < 1e-12) return distance2D(pt, p1);
  const t = Math.max(0, ((pt.x - p1.x) * dx + (pt.y - p1.y) * dy) / lenSq);
  return Math.hypot(pt.x - (p1.x + t * dx), pt.y - (p1.y + t * dy));
}

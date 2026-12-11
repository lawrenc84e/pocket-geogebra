import type {
  AngleUnit,
  CircleObject,
  FunctionObject,
  LineObject,
  MathObject,
  MeasurementObject,
  PointObject,
  PolygonObject,
  Vec2,
} from '../types/math';
import {
  createBaseScope,
  evalNumeric,
  findExtremaInRange,
  findRootsInRange,
  formatNumber,
  makeScalarEvaluator,
  simpsonIntegral,
} from './expression';
import {
  angleBisectorFromPoints,
  circleFromThreePoints,
  distance2D,
  intersectCircleCircle,
  intersectFunctionCircle,
  intersectFunctionLine,
  intersectFunctions,
  intersectLineCircle,
  intersectLineLine,
  lineFromTwoPoints,
  measureAngleABC,
  midpoint2D,
  normalizeLine,
  parallelLineThrough,
  perpBisectorFromPoints,
  perpendicularLineThrough,
  pointOnInfiniteLineAtParam,
  polygonArea,
  polygonPerimeter,
  reflectPointAcrossLine,
  rotatePointAround,
  tangentLinesPointToCircle,
  tangentLineToFunction,
} from './geometry2d';

export interface EvalContext {
  scope: Record<string, unknown>;
  vars: Record<string, number>;
  fns: Record<string, (x: number) => number>;
  objectMap: Map<string, MathObject>;
  byName: Map<string, MathObject>;
  xMin: number;
  xMax: number;
  angleUnit: AngleUnit;
  decimals: number;
}

export function buildFunctionEvaluator(
  obj: FunctionObject,
  baseScope: Record<string, unknown>,
): (x: number) => number {
  return makeScalarEvaluator(obj.expr, obj.variable || 'x', baseScope);
}

function getLineEq(obj: LineObject) {
  return { a: obj.a, b: obj.b, c: obj.c, subKind: obj.subKind, p1: obj.p1, p2: obj.p2 };
}

function computeIntersectionPoints(
  obj1: MathObject,
  obj2: MathObject,
  ctx: EvalContext,
): Vec2[] {
  if (obj1.kind === 'line' && obj2.kind === 'line') {
    return intersectLineLine(getLineEq(obj1), getLineEq(obj2));
  }
  if (obj1.kind === 'line' && obj2.kind === 'circle') {
    return intersectLineCircle(getLineEq(obj1), obj2);
  }
  if (obj1.kind === 'circle' && obj2.kind === 'line') {
    return intersectLineCircle(getLineEq(obj2), obj1);
  }
  if (obj1.kind === 'circle' && obj2.kind === 'circle') {
    return intersectCircleCircle(obj1, obj2);
  }
  if (obj1.kind === 'function' && obj2.kind === 'function') {
    const f1 = ctx.fns[obj1.name] || buildFunctionEvaluator(obj1, ctx.scope);
    const f2 = ctx.fns[obj2.name] || buildFunctionEvaluator(obj2, ctx.scope);
    return intersectFunctions(f1, f2, ctx.xMin, ctx.xMax);
  }
  if (obj1.kind === 'function' && obj2.kind === 'line') {
    const f1 = ctx.fns[obj1.name] || buildFunctionEvaluator(obj1, ctx.scope);
    return intersectFunctionLine(f1, getLineEq(obj2), ctx.xMin, ctx.xMax);
  }
  if (obj1.kind === 'line' && obj2.kind === 'function') {
    const f2 = ctx.fns[obj2.name] || buildFunctionEvaluator(obj2, ctx.scope);
    return intersectFunctionLine(f2, getLineEq(obj1), ctx.xMin, ctx.xMax);
  }
  if (obj1.kind === 'function' && obj2.kind === 'circle') {
    const f1 = ctx.fns[obj1.name] || buildFunctionEvaluator(obj1, ctx.scope);
    return intersectFunctionCircle(f1, obj2);
  }
  if (obj1.kind === 'circle' && obj2.kind === 'function') {
    const f2 = ctx.fns[obj2.name] || buildFunctionEvaluator(obj2, ctx.scope);
    return intersectFunctionCircle(f2, obj1);
  }
  return [];
}

function sortObjectsTopologically(objects: MathObject[]): MathObject[] {
  const byId = new Map(objects.map((o) => [o.id, o]));
  const visited = new Set<string>();
  const visiting = new Set<string>();
  const ordered: MathObject[] = [];

  const visit = (id: string) => {
    if (visited.has(id) || visiting.has(id)) return;
    const obj = byId.get(id);
    if (!obj) return;
    visiting.add(id);
    for (const depId of obj.dependencies) {
      visit(depId);
    }
    visiting.delete(id);
    visited.add(id);
    ordered.push(obj);
  };

  for (const o of objects) visit(o.id);
  return ordered;
}

export function recomputeAllObjects(
  objects: MathObject[],
  options: { xMin?: number; xMax?: number; angleUnit?: AngleUnit; decimals?: number } = {},
): MathObject[] {
  const xMin = options.xMin ?? -20;
  const xMax = options.xMax ?? 20;
  const angleUnit = options.angleUnit ?? 'rad';
  const decimals = options.decimals ?? 2;

  const sorted = sortObjectsTopologically(objects);
  const objectMap = new Map<string, MathObject>();
  const byName = new Map<string, MathObject>();
  const vars: Record<string, number> = {};
  const fns: Record<string, (x: number) => number> = {};

  const ctx: EvalContext = {
    scope: createBaseScope(vars, fns),
    vars,
    fns,
    objectMap,
    byName,
    xMin,
    xMax,
    angleUnit,
    decimals,
  };

  const refreshScope = () => {
    ctx.scope = createBaseScope(ctx.vars, ctx.fns);
  };

  const getPt = (id: string): Vec2 | null => {
    const o = objectMap.get(id);
    if (o && o.kind === 'point' && Number.isFinite(o.x) && Number.isFinite(o.y)) {
      return { x: o.x, y: o.y };
    }
    return null;
  };

  const evaluatedById = new Map<string, MathObject>();

  for (const rawObj of sorted) {
    let updated: MathObject = rawObj;

    if (rawObj.kind === 'slider') {
      vars[rawObj.name] = rawObj.value;
      refreshScope();
    } else if (rawObj.kind === 'function') {
      const fn = buildFunctionEvaluator(rawObj, ctx.scope);
      fns[rawObj.name] = fn;
      refreshScope();
    } else if (rawObj.kind === 'parametric') {
      const tMin = evalNumeric(rawObj.tMinExpr, ctx.scope);
      const tMax = evalNumeric(rawObj.tMaxExpr, ctx.scope);
      updated = {
        ...rawObj,
        tMin: Number.isFinite(tMin) ? tMin : 0,
        tMax: Number.isFinite(tMax) ? tMax : Math.PI * 2,
      };
    } else if (rawObj.kind === 'polar') {
      const tMin = evalNumeric(rawObj.thetaMinExpr, ctx.scope);
      const tMax = evalNumeric(rawObj.thetaMaxExpr, ctx.scope);
      updated = {
        ...rawObj,
        thetaMin: Number.isFinite(tMin) ? tMin : 0,
        thetaMax: Number.isFinite(tMax) ? tMax : Math.PI * 2,
      };
    } else if (rawObj.kind === 'point') {
      updated = evaluatePoint(rawObj, ctx, getPt);
      if (updated.kind === 'point' && Number.isFinite(updated.x) && Number.isFinite(updated.y)) {
        vars[`x_${updated.name}`] = updated.x;
        vars[`y_${updated.name}`] = updated.y;
        refreshScope();
      }
    } else if (rawObj.kind === 'line') {
      updated = evaluateLine(rawObj, ctx, getPt);
    } else if (rawObj.kind === 'circle') {
      updated = evaluateCircle(rawObj, ctx, getPt);
    } else if (rawObj.kind === 'polygon') {
      const vertices: Vec2[] = [];
      let valid = true;
      for (const vid of rawObj.vertexIds) {
        const pt = getPt(vid);
        if (!pt) {
          valid = false;
          break;
        }
        vertices.push(pt);
      }
      updated = {
        ...rawObj,
        vertices: valid ? vertices : [],
        area: valid ? polygonArea(vertices) : 0,
        perimeter: valid ? polygonPerimeter(vertices) : 0,
        undefinedReason: valid ? undefined : '꼭짓점이 유효하지 않음',
      } as PolygonObject;
    } else if (rawObj.kind === 'integral') {
      const target = objectMap.get(rawObj.targetId);
      const aVal = evalNumeric(rawObj.aExpr, ctx.scope);
      const bVal = evalNumeric(rawObj.bExpr, ctx.scope);
      if (target?.kind === 'function' && Number.isFinite(aVal) && Number.isFinite(bVal)) {
        const fn = fns[target.name] || buildFunctionEvaluator(target, ctx.scope);
        const areaValue = simpsonIntegral(fn, aVal, bVal, 240);
        updated = { ...rawObj, aVal, bVal, areaValue, undefinedReason: undefined };
      } else {
        updated = { ...rawObj, aVal: NaN, bVal: NaN, areaValue: NaN, undefinedReason: '적분 대상 없음' };
      }
    } else if (rawObj.kind === 'measurement') {
      updated = evaluateMeasurement(rawObj, ctx, getPt);
    }

    objectMap.set(updated.id, updated);
    byName.set(updated.name, updated);
    evaluatedById.set(updated.id, updated);
  }

  // Return in original array order so UI list order remains stable
  return objects.map((o) => evaluatedById.get(o.id) ?? o);
}

function evaluatePoint(
  obj: PointObject,
  ctx: EvalContext,
  getPt: (id: string) => Vec2 | null,
): PointObject {
  const def = obj.def;
  let x = obj.x;
  let y = obj.y;
  let undefinedReason: string | undefined;

  if (def.type === 'free') {
    if (def.xExpr) {
      const nx = evalNumeric(def.xExpr, ctx.scope);
      if (Number.isFinite(nx)) x = nx;
      else undefinedReason = '좌표 계산 오류';
    }
    if (def.yExpr) {
      const ny = evalNumeric(def.yExpr, ctx.scope);
      if (Number.isFinite(ny)) y = ny;
      else undefinedReason = '좌표 계산 오류';
    }
  } else if (def.type === 'midpoint') {
    const a = getPt(def.aId);
    const b = getPt(def.bId);
    if (a && b) {
      const m = midpoint2D(a, b);
      x = m.x;
      y = m.y;
    } else {
      x = NaN;
      y = NaN;
      undefinedReason = '대상 점 없음';
    }
  } else if (def.type === 'onObject') {
    const target = ctx.objectMap.get(def.targetId);
    if (target?.kind === 'function') {
      const fn = ctx.fns[target.name] || buildFunctionEvaluator(target, ctx.scope);
      x = def.param;
      y = fn(x);
      if (!Number.isFinite(y)) undefinedReason = '정의역 밖';
    } else if (target?.kind === 'circle') {
      x = target.cx + target.r * Math.cos(def.param);
      y = target.cy + target.r * Math.sin(def.param);
    } else if (target?.kind === 'line') {
      if ((target.subKind === 'segment' || target.subKind === 'vector' || target.subKind === 'ray') && target.p1 && target.p2) {
        const t = target.subKind === 'ray' ? Math.max(0, def.param) : Math.max(0, Math.min(1, def.param));
        x = target.p1.x + t * (target.p2.x - target.p1.x);
        y = target.p1.y + t * (target.p2.y - target.p1.y);
      } else {
        const pt = pointOnInfiniteLineAtParam(getLineEq(target), def.param);
        x = pt.x;
        y = pt.y;
      }
    } else {
      x = NaN;
      y = NaN;
      undefinedReason = '대상 객체 없음';
    }
  } else if (def.type === 'intersect') {
    const o1 = ctx.objectMap.get(def.obj1Id);
    const o2 = ctx.objectMap.get(def.obj2Id);
    if (o1 && o2) {
      const pts = computeIntersectionPoints(o1, o2, ctx);
      const pt = pts[def.index];
      if (pt) {
        x = pt.x;
        y = pt.y;
      } else {
        x = NaN;
        y = NaN;
        undefinedReason = '교점 없음';
      }
    } else {
      x = NaN;
      y = NaN;
      undefinedReason = '대상 객체 없음';
    }
  } else if (def.type === 'root') {
    const target = ctx.objectMap.get(def.targetId);
    if (target?.kind === 'function') {
      const fn = ctx.fns[target.name] || buildFunctionEvaluator(target, ctx.scope);
      const rawLo = def.aExpr ? evalNumeric(def.aExpr, ctx.scope) : ctx.xMin;
      const rawHi = def.bExpr ? evalNumeric(def.bExpr, ctx.scope) : ctx.xMax;
      const lo = Number.isFinite(rawLo) ? rawLo : ctx.xMin;
      const hi = Number.isFinite(rawHi) ? rawHi : ctx.xMax;
      const roots = findRootsInRange(fn, lo, hi, 360);
      const r = roots[def.index];
      if (r !== undefined) {
        x = r;
        y = 0;
      } else {
        x = NaN;
        y = NaN;
        undefinedReason = '근 없음';
      }
    }
  } else if (def.type === 'extremum') {
    const target = ctx.objectMap.get(def.targetId);
    if (target?.kind === 'function') {
      const fn = ctx.fns[target.name] || buildFunctionEvaluator(target, ctx.scope);
      const ext = findExtremaInRange(fn, ctx.xMin, ctx.xMax);
      const item = ext[def.index];
      if (item) {
        x = item.x;
        y = item.y;
      } else {
        x = NaN;
        y = NaN;
        undefinedReason = '극값 없음';
      }
    }
  } else if (def.type === 'reflect') {
    const target = ctx.objectMap.get(def.targetId);
    const mirror = ctx.objectMap.get(def.mirrorId);
    if (target?.kind === 'point' && mirror?.kind === 'line') {
      const pt = reflectPointAcrossLine({ x: target.x, y: target.y }, getLineEq(mirror));
      x = pt.x;
      y = pt.y;
    } else if (target?.kind === 'point' && mirror?.kind === 'point') {
      x = 2 * mirror.x - target.x;
      y = 2 * mirror.y - target.y;
    } else {
      x = NaN;
      y = NaN;
      undefinedReason = '대칭 대상 없음';
    }
  } else if (def.type === 'rotate') {
    const target = getPt(def.targetId);
    const center = getPt(def.centerId);
    const angleDegOrRad = evalNumeric(def.angleExpr, ctx.scope);
    if (target && center && Number.isFinite(angleDegOrRad)) {
      const rad = ctx.angleUnit === 'deg' ? (angleDegOrRad * Math.PI) / 180 : angleDegOrRad;
      const pt = rotatePointAround(target, center, rad);
      x = pt.x;
      y = pt.y;
    } else {
      x = NaN;
      y = NaN;
      undefinedReason = '회전 대상 없음';
    }
  } else if (def.type === 'translate') {
    const target = getPt(def.targetId);
    const vec = ctx.objectMap.get(def.vectorId);
    if (target && vec?.kind === 'line' && vec.p1 && vec.p2) {
      x = target.x + (vec.p2.x - vec.p1.x);
      y = target.y + (vec.p2.y - vec.p1.y);
    } else {
      x = NaN;
      y = NaN;
    }
  }

  let traceHistory = obj.traceHistory;
  if (obj.showTrace && Number.isFinite(x) && Number.isFinite(y)) {
    const last = traceHistory?.[traceHistory.length - 1];
    if (!last || Math.hypot(last.x - x, last.y - y) > 0.02) {
      traceHistory = [...(traceHistory || []).slice(-180), { x, y }];
    }
  }

  return { ...obj, x, y, undefinedReason, traceHistory };
}

function evaluateLine(
  obj: LineObject,
  ctx: EvalContext,
  getPt: (id: string) => Vec2 | null,
): LineObject {
  const def = obj.def;
  if (def.type === 'twoPoints') {
    const p1 = getPt(def.aId);
    const p2 = getPt(def.bId);
    if (!p1 || !p2) {
      return { ...obj, p1: undefined, p2: undefined, undefinedReason: '점 없음' };
    }
    const eq = lineFromTwoPoints(p1, p2);
    const length = distance2D(p1, p2);
    const slope = Math.abs(p2.x - p1.x) < 1e-10 ? Infinity : (p2.y - p1.y) / (p2.x - p1.x);
    return { ...obj, ...eq, p1, p2, length, slope, undefinedReason: undefined };
  }

  if (def.type === 'perpendicular' || def.type === 'parallel') {
    const pt = getPt(def.pointId);
    const target = ctx.objectMap.get(def.targetId);
    if (!pt || target?.kind !== 'line') {
      return { ...obj, undefinedReason: '기준 직선 또는 점 없음' };
    }
    const eq =
      def.type === 'perpendicular'
        ? perpendicularLineThrough(pt, getLineEq(target))
        : parallelLineThrough(pt, getLineEq(target));
    const dir = { x: -eq.b, y: eq.a };
    return {
      ...obj,
      ...eq,
      p1: pt,
      p2: { x: pt.x + dir.x, y: pt.y + dir.y },
      slope: Math.abs(eq.b) < 1e-10 ? Infinity : -eq.a / eq.b,
      undefinedReason: undefined,
    };
  }

  if (def.type === 'perpBisector') {
    if (def.bId) {
      const a = getPt(def.aId);
      const b = getPt(def.bId);
      if (!a || !b) return { ...obj, undefinedReason: '점 없음' };
      const { eq, mid, dir } = perpBisectorFromPoints(a, b);
      return { ...obj, ...eq, p1: mid, p2: { x: mid.x + dir.x, y: mid.y + dir.y }, undefinedReason: undefined };
    }
    const seg = ctx.objectMap.get(def.aId);
    if (seg?.kind === 'line' && seg.p1 && seg.p2) {
      const { eq, mid, dir } = perpBisectorFromPoints(seg.p1, seg.p2);
      return { ...obj, ...eq, p1: mid, p2: { x: mid.x + dir.x, y: mid.y + dir.y }, undefinedReason: undefined };
    }
    return { ...obj, undefinedReason: '선분 없음' };
  }

  if (def.type === 'angleBisector') {
    const a = getPt(def.aId);
    const b = getPt(def.bId);
    const c = getPt(def.cId);
    if (!a || !b || !c) return { ...obj, undefinedReason: '점 없음' };
    const { eq, dir } = angleBisectorFromPoints(a, b, c);
    return { ...obj, ...eq, p1: b, p2: { x: b.x + dir.x, y: b.y + dir.y }, undefinedReason: undefined };
  }

  if (def.type === 'tangent') {
    const target = ctx.objectMap.get(def.targetId);
    if (target?.kind === 'function') {
      const ptObj = ctx.objectMap.get(def.pointOrX);
      const x0 = ptObj?.kind === 'point' ? ptObj.x : evalNumeric(def.pointOrX, ctx.scope);
      const fn = ctx.fns[target.name] || buildFunctionEvaluator(target, ctx.scope);
      const res = tangentLineToFunction(x0, fn);
      if (!res) return { ...obj, undefinedReason: '접선 정의 안 됨' };
      return {
        ...obj,
        ...res.eq,
        p1: res.p1,
        p2: res.p2,
        slope: res.slope,
        undefinedReason: undefined,
      };
    }
    if (target?.kind === 'circle') {
      const pt = getPt(def.pointOrX);
      if (!pt) return { ...obj, undefinedReason: '점 없음' };
      const tangents = tangentLinesPointToCircle(pt, target);
      const eq = tangents[def.index ?? 0];
      if (!eq) return { ...obj, undefinedReason: '원 내부의 점' };
      return {
        ...obj,
        ...eq,
        p1: pt,
        p2: { x: pt.x - eq.b, y: pt.y + eq.a },
        undefinedReason: undefined,
      };
    }
  }

  if (def.type === 'equation') {
    const eq = normalizeLine(def.a, def.b, def.c);
    return {
      ...obj,
      ...eq,
      slope: Math.abs(eq.b) < 1e-10 ? Infinity : -eq.a / eq.b,
      undefinedReason: undefined,
    };
  }

  return obj;
}

function evaluateCircle(
  obj: CircleObject,
  ctx: EvalContext,
  getPt: (id: string) => Vec2 | null,
): CircleObject {
  const def = obj.def;
  if (def.type === 'centerPoint') {
    const c = getPt(def.centerId);
    const p = getPt(def.throughId);
    if (!c || !p) return { ...obj, cx: NaN, cy: NaN, r: NaN, undefinedReason: '점 없음' };
    return { ...obj, cx: c.x, cy: c.y, r: distance2D(c, p), undefinedReason: undefined };
  }
  if (def.type === 'centerRadius') {
    const c = getPt(def.centerId);
    const r = evalNumeric(def.radiusExpr, ctx.scope);
    if (!c || !Number.isFinite(r) || r <= 0) {
      return { ...obj, cx: NaN, cy: NaN, r: NaN, undefinedReason: '유효하지 않은 반지름' };
    }
    return { ...obj, cx: c.x, cy: c.y, r, undefinedReason: undefined };
  }
  if (def.type === 'threePoints') {
    const a = getPt(def.aId);
    const b = getPt(def.bId);
    const c = getPt(def.cId);
    if (!a || !b || !c) return { ...obj, cx: NaN, cy: NaN, r: NaN, undefinedReason: '점 없음' };
    const res = circleFromThreePoints(a, b, c);
    if (!res) return { ...obj, cx: NaN, cy: NaN, r: NaN, undefinedReason: '세 점이 일직선' };
    return { ...obj, ...res, undefinedReason: undefined };
  }
  return obj;
}

function evaluateMeasurement(
  obj: MeasurementObject,
  ctx: EvalContext,
  getPt: (id: string) => Vec2 | null,
): MeasurementObject {
  const def = obj.def;
  if (def.type === 'distance') {
    const a = getPt(def.aId);
    const b = getPt(def.bId);
    if (!a || !b) return { ...obj, value: NaN, text: '정의 안 됨', undefinedReason: '점 없음' };
    const d = distance2D(a, b);
    return {
      ...obj,
      value: d,
      text: `${formatNumber(d, ctx.decimals)}`,
      anchor: midpoint2D(a, b),
      undefinedReason: undefined,
    };
  }
  if (def.type === 'angle') {
    const a = getPt(def.aId);
    const b = getPt(def.bId);
    const c = getPt(def.cId);
    if (!a || !b || !c) return { ...obj, value: NaN, text: '정의 안 됨', undefinedReason: '점 없음' };
    const ang = measureAngleABC(a, b, c);
    const value = ctx.angleUnit === 'deg' ? ang.degrees : ang.radians;
    const text =
      ctx.angleUnit === 'deg'
        ? `${formatNumber(ang.degrees, 1)}°`
        : `${formatNumber(ang.radians, ctx.decimals)} rad`;
    return {
      ...obj,
      value,
      text,
      anchor: b,
      angleStart: ang.startAngle,
      angleSweep: ang.sweepAngle,
      undefinedReason: undefined,
    };
  }
  if (def.type === 'area') {
    const target = ctx.objectMap.get(def.targetId);
    if (target?.kind === 'polygon') {
      const cx = target.vertices.reduce((s, v) => s + v.x, 0) / Math.max(1, target.vertices.length);
      const cy = target.vertices.reduce((s, v) => s + v.y, 0) / Math.max(1, target.vertices.length);
      return {
        ...obj,
        value: target.area,
        text: `Area = ${formatNumber(target.area, ctx.decimals)}`,
        anchor: { x: cx, y: cy },
        undefinedReason: undefined,
      };
    }
    if (target?.kind === 'circle') {
      const area = Math.PI * target.r * target.r;
      return {
        ...obj,
        value: area,
        text: `Area = ${formatNumber(area, ctx.decimals)}`,
        anchor: { x: target.cx, y: target.cy },
        undefinedReason: undefined,
      };
    }
  }
  if (def.type === 'slope') {
    const target = ctx.objectMap.get(def.targetId);
    if (target?.kind === 'line' && target.slope !== undefined) {
      const text = Number.isFinite(target.slope)
        ? `m = ${formatNumber(target.slope, ctx.decimals)}`
        : 'm = ∞';
      return {
        ...obj,
        value: target.slope,
        text,
        anchor: target.p1,
        undefinedReason: undefined,
      };
    }
  }
  return obj;
}

export function getNextObjectName(objects: MathObject[], kind: 'point' | 'function' | 'slider' | 'line' | 'circle' | 'polygon' | 'other'): string {
  const used = new Set(objects.map((o) => o.name));
  if (kind === 'point') {
    const letters = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
    for (const ch of letters) if (!used.has(ch)) return ch;
    let i = 1;
    while (used.has(`P_{${i}}`)) i++;
    return `P_{${i}}`;
  }
  if (kind === 'function') {
    for (const ch of ['f', 'g', 'h', 'p', 'q', 'k', 'm']) if (!used.has(ch)) return ch;
    let i = 1;
    while (used.has(`f_${i}`)) i++;
    return `f_${i}`;
  }
  if (kind === 'slider') {
    for (const ch of ['a', 'b', 'c', 'd', 'k', 'm', 'n', 't']) if (!used.has(ch)) return ch;
    let i = 1;
    while (used.has(`s_${i}`)) i++;
    return `s_${i}`;
  }
  if (kind === 'line') {
    for (const ch of ['l', 'm', 'n', 'r', 's', 'u', 'v']) if (!used.has(ch)) return ch;
    let i = 1;
    while (used.has(`l_${i}`)) i++;
    return `l_${i}`;
  }
  if (kind === 'circle') {
    for (const ch of ['c', 'd', 'e', 'k']) if (!used.has(ch)) return ch;
    let i = 1;
    while (used.has(`c_${i}`)) i++;
    return `c_${i}`;
  }
  if (kind === 'polygon') {
    let i = 1;
    while (used.has(`poly${i}`)) i++;
    return `poly${i}`;
  }
  let i = 1;
  while (used.has(`obj${i}`)) i++;
  return `obj${i}`;
}

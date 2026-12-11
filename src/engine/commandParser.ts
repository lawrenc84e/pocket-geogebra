import {
  CircleObject,
  FunctionObject,
  ImplicitObject,
  IntegralObject,
  LineObject,
  MathObject,
  MeasurementObject,
  Object3D,
  ParametricObject,
  PointListObject,
  PointObject,
  PolarObject,
  PolygonObject,
  RelationOp,
  SliderObject,
  Vec2,
} from '../types/math';
import { computeSymbolicDerivative, computeSymbolicIntegral } from './cas';
import {
  createBaseScope,
  evalNumeric,
  exprToLatex,
  isValidMathExpr,
  matchSingleCommandCall,
  normalizeMathText,
} from './expression';
import { buildFunctionEvaluator, getNextObjectName, recomputeAllObjects } from './evaluator';
import { fitExponentialRegression, fitLinearRegression, fitPolynomialRegression } from './regression';

export const OBJECT_PALETTE = [
  '#2563eb', // Blue
  '#dc2626', // Red
  '#059669', // Emerald
  '#d97706', // Amber
  '#7c3aed', // Violet
  '#0891b2', // Cyan
  '#db2777', // Pink
];

let uidCounter = 1;
export function nextId(prefix = 'obj'): string {
  return `${prefix}_${Date.now().toString(36)}_${(uidCounter++).toString(36)}`;
}

export function pickColor(objects: MathObject[]): string {
  return OBJECT_PALETTE[objects.length % OBJECT_PALETTE.length];
}

function splitTopLevel(str: string): string[] {
  const out: string[] = [];
  let depth = 0;
  let cur = '';
  for (const ch of str) {
    if (ch === '(' || ch === '[' || ch === '{') depth++;
    else if (ch === ')' || ch === ']' || ch === '}') depth = Math.max(0, depth - 1);
    if (ch === ',' && depth === 0) {
      out.push(cur.trim());
      cur = '';
    } else {
      cur += ch;
    }
  }
  if (cur.trim()) out.push(cur.trim());
  return out;
}

function makeBase(
  id: string,
  name: string,
  rawInput: string,
  color: string,
  dependencies: string[] = [],
  latex?: string,
) {
  return {
    id,
    name,
    rawInput,
    color,
    visible: true,
    labelMode: 'name' as const,
    lineWidth: 2.5,
    lineStyle: 'solid' as const,
    opacity: 0.22,
    dependencies,
    latex,
  };
}

function parsePointTuple(expr: string, scope: Record<string, unknown>): number[] | null {
  const m = expr.trim().match(/^\(([\s\S]+)\)$/);
  if (!m) return null;
  const parts = splitTopLevel(m[1]);
  if (parts.length !== 2 && parts.length !== 3) return null;
  const vals = parts.map((p) => evalNumeric(p, scope));
  if (vals.some((v) => !Number.isFinite(v))) return null;
  return vals;
}

function parsePointListLiteral(expr: string, scope: Record<string, unknown>): Vec2[] | null {
  const m = expr.trim().match(/^\{([\s\S]+)\}$/);
  if (!m) return null;
  const parts = splitTopLevel(m[1]);
  const pts: Vec2[] = [];
  for (const p of parts) {
    const tuple = parsePointTuple(p, scope);
    if (!tuple || tuple.length !== 2) return null;
    pts.push({ x: tuple[0], y: tuple[1] });
  }
  return pts.length > 0 ? pts : null;
}

export interface ParseResult {
  created: MathObject[];
  error?: string;
  switchView?: '2d' | '3d';
}

export function parseInputToObjects(
  rawInput: string,
  existing: MathObject[],
  defaultLineWidth = 2.5,
  defaultPointSize = 5.5,
): ParseResult {
  const input = rawInput.trim();
  if (!input) return { created: [], error: '수식이나 명령어를 입력하세요.' };

  const byName = new Map(existing.map((o) => [o.name, o]));
  const vars: Record<string, number> = {};
  const fns: Record<string, (x: number) => number> = {};
  for (const o of existing) {
    if (o.kind === 'slider') vars[o.name] = o.value;
    if (o.kind === 'point') {
      vars[`x_${o.name}`] = o.x;
      vars[`y_${o.name}`] = o.y;
    }
  }
  const baseForFns = createBaseScope(vars);
  for (const o of existing) {
    if (o.kind === 'function') {
      fns[o.name] = buildFunctionEvaluator(o, baseForFns);
    }
  }
  const scope = createBaseScope(vars, fns);

  // Check optional explicit assignment: e.g. A = ..., f(x) = ..., z = ..., a = ...
  let explicitName: string | undefined;
  let explicitVar: string | undefined;
  let secondVar: string | undefined;
  let rhs = input;

  // f(x) = ... or f(x, y) = ...
  const fnAssign = input.match(/^([a-zA-Z]\w*)\(\s*([a-zA-Z])\s*(?:,\s*([a-zA-Z])\s*)?\)\s*=\s*([\s\S]+)$/);
  if (fnAssign) {
    explicitName = fnAssign[1];
    explicitVar = fnAssign[2];
    secondVar = fnAssign[3];
    rhs = fnAssign[4].trim();
  } else {
    // Simple name = rhs (make sure not x^2 + y^2 = 9 or y = x^2 or z = ...)
    const simpleAssign = input.match(/^([a-zA-Z]\w*)\s*=\s*([\s\S]+)$/);
    if (simpleAssign) {
      const lhsName = simpleAssign[1];
      const rhsBody = simpleAssign[2].trim();
      if (lhsName === 'y' || lhsName === 'z' || lhsName === 'r') {
        // y = ..., z = ..., r = ... are equations/surfaces/polar, handled below!
      } else if (lhsName === 'x') {
        // Vertical line x = c!
        const val = evalNumeric(rhsBody, scope);
        if (Number.isFinite(val)) {
          const line: LineObject = {
            ...makeBase(nextId('line'), getNextObjectName(existing, 'line'), input, pickColor(existing), [], input),
            kind: 'line',
            subKind: 'line',
            def: { type: 'equation', a: 1, b: 0, c: -val },
            a: 1,
            b: 0,
            c: -val,
            lineWidth: defaultLineWidth,
          };
          return { created: [line] };
        }
      } else {
        explicitName = lhsName;
        rhs = rhsBody;
      }
    }
  }

  // 1) 2-variable 3D function: f(x, y) = ... or z = ...
  if (
    (explicitVar === 'x' && secondVar === 'y') ||
    /^z\s*=/.test(input)
  ) {
    const exprBody = /^z\s*=/.test(input) ? input.replace(/^z\s*=\s*/, '') : rhs;
    if (!isValidMathExpr(exprBody)) {
      return { created: [], error: '3D 수식 문법을 확인해 주세요.' };
    }
    const normExpr = normalizeMathText(exprBody);
    const obj: Object3D = {
      ...makeBase(
        nextId('obj3d'),
        explicitName || getNextObjectName(existing, 'function'),
        input,
        pickColor(existing),
        findSliderDeps(normExpr, existing),
        `z = ${exprToLatex(exprBody)}`,
      ),
      kind: 'object3d',
      subKind: 'surface',
      expr: normExpr,
      lineWidth: defaultLineWidth,
    };
    return { created: [obj], switchView: '3d' };
  }

  // 2) Polar curve: r = f(theta) or r(theta) = ...
  if (/^r\s*=/.test(input) || (explicitName === 'r' && (explicitVar === 'theta' || explicitVar === 'θ'))) {
    const rExpr = /^r\s*=/.test(input) ? input.replace(/^r\s*=\s*/, '') : rhs;
    if (!isValidMathExpr(rExpr)) {
      return { created: [], error: '극좌표 수식 문법을 확인해 주세요.' };
    }
    const normR = normalizeMathText(rExpr);
    const obj: PolarObject = {
      ...makeBase(
        nextId('polar'),
        getNextObjectName(existing, 'function'),
        input,
        pickColor(existing),
        findSliderDeps(normR, existing),
        `r(\\theta) = ${exprToLatex(rExpr)}`,
      ),
      kind: 'polar',
      rExpr: normR,
      thetaMinExpr: '0',
      thetaMaxExpr: '2*pi',
      thetaMin: 0,
      thetaMax: Math.PI * 2,
      lineWidth: defaultLineWidth,
    };
    return { created: [obj] };
  }

  // 3) Point tuple: A = (2, 3), (1, 4), or 3D P = (1, 2, 3)
  const tuple = parsePointTuple(rhs, scope);
  if (tuple) {
    if (tuple.length === 3) {
      const obj3d: Object3D = {
        ...makeBase(
          nextId('p3d'),
          explicitName || getNextObjectName(existing, 'point'),
          input,
          pickColor(existing),
          [],
          `(${tuple.join(', ')})`,
        ),
        kind: 'object3d',
        subKind: 'point3d',
        coords: [tuple[0], tuple[1], tuple[2]],
      };
      return { created: [obj3d], switchView: '3d' };
    }
    const coordsText = rhs.slice(1, -1);
    const [xExpr, yExpr] = splitTopLevel(coordsText);
    const normX = normalizeMathText(xExpr);
    const normY = normalizeMathText(yExpr);
    const ptDeps = findDynamicDeps(`${normX} ${normY}`, existing);
    const pt: PointObject = {
      ...makeBase(
        nextId('pt'),
        explicitName || getNextObjectName(existing, 'point'),
        input,
        pickColor(existing),
        ptDeps,
      ),
      kind: 'point',
      def: ptDeps.length > 0 ? { type: 'free', xExpr: normX, yExpr: normY } : { type: 'free' },
      x: tuple[0],
      y: tuple[1],
      size: defaultPointSize,
    };
    return { created: [pt] };
  }

  // 4) Parametric shorthand (cos(t), sin(t)) containing `t`
  const paramShortMatch = rhs.match(/^\(([\s\S]+)\)$/);
  if (paramShortMatch) {
    const parts = splitTopLevel(paramShortMatch[1]);
    if (parts.length === 2 && /\bt\b/.test(rhs)) {
      const normX = normalizeMathText(parts[0]);
      const normY = normalizeMathText(parts[1]);
      if (!isValidMathExpr(normX) || !isValidMathExpr(normY)) {
        return { created: [], error: '매개변수 수식 문법을 확인해 주세요.' };
      }
      const obj: ParametricObject = {
        ...makeBase(
          nextId('param'),
          explicitName || getNextObjectName(existing, 'function'),
          input,
          pickColor(existing),
          findSliderDeps(`${normX} ${normY}`, existing),
        ),
        kind: 'parametric',
        xExpr: normX,
        yExpr: normY,
        param: 't',
        tMinExpr: '0',
        tMaxExpr: '2*pi',
        tMin: 0,
        tMax: Math.PI * 2,
        lineWidth: defaultLineWidth,
      };
      return { created: [obj] };
    }
  }

  // 5) Point list literal: {(1,2), (2,3)}
  const ptList = parsePointListLiteral(rhs, scope);
  if (ptList) {
    const obj: PointListObject = {
      ...makeBase(nextId('list'), explicitName || getNextObjectName(existing, 'other'), input, pickColor(existing)),
      kind: 'pointList',
      points: ptList,
      connected: false,
    };
    return { created: [obj] };
  }

  // 6) GeoGebra-style commands: Command(...)
  const cmdMatch = matchSingleCommandCall(rhs);
  if (cmdMatch) {
    const cmd = cmdMatch.cmd.toLowerCase();
    const args = splitTopLevel(cmdMatch.argsRaw);

    const res = parseCommand(cmd, args, input, explicitName, existing, scope, defaultLineWidth, defaultPointSize);
    if (res) return res;
  }

  // 7) Prime derivative shorthand: f'(x) or f''(x)
  const primeMatch = rhs.match(/^([a-zA-Z]\w*)('+)(?:\([a-zA-Z]\))?$/);
  if (primeMatch) {
    const [, fnName, primes] = primeMatch;
    const target = byName.get(fnName);
    if (target?.kind === 'function') {
      const deriv = computeSymbolicDerivative(target.expr, target.variable, primes.length);
      if (deriv.plotExpr) {
        const fnObj: FunctionObject = {
          ...makeBase(
            nextId('fn'),
            explicitName || `${fnName}${primes}`,
            input,
            pickColor(existing),
            [target.id],
            deriv.outputLatex,
          ),
          kind: 'function',
          expr: deriv.plotExpr,
          variable: target.variable,
          derivativeOfId: target.id,
          derivativeOrder: primes.length,
          lineWidth: defaultLineWidth,
          lineStyle: 'dashed',
        };
        return { created: [fnObj] };
      }
    }
  }

  // 8) Scalar assignment -> Slider! e.g. `a = 2`
  if (explicitName && !explicitVar && !/[xy]/.test(rhs)) {
    const val = evalNumeric(rhs, scope);
    if (Number.isFinite(val)) {
      const span = Math.max(5, Math.ceil(Math.abs(val) * 2));
      const slider: SliderObject = {
        ...makeBase(nextId('slider'), explicitName, input, pickColor(existing)),
        kind: 'slider',
        value: val,
        min: -span,
        max: span,
        step: 0.1,
        playing: false,
        speed: 1,
        oscillate: true,
      };
      return { created: [slider] };
    }
  }

  // 9) Implicit equations or inequalities: x^2 + y^2 = 9, y <= x^2, x + y = 3
  const relMatch = input.match(/^([\s\S]+?)(<=|>=|<|>|=)([\s\S]+)$/);
  if (relMatch && !explicitName) {
    const lhsRaw = relMatch[1].trim();
    const op = relMatch[2] as RelationOp;
    const rhsRaw = relMatch[3].trim();

    // If `y = expr(x)` with NO `y` on rhs -> explicit FunctionObject!
    if (lhsRaw === 'y' && op === '=' && !/\by\b/.test(rhsRaw)) {
      const norm = normalizeMathText(rhsRaw);
      if (!isValidMathExpr(norm)) {
        return { created: [], error: '수식 문법을 확인해 주세요.' };
      }
      const fnObj: FunctionObject = {
        ...makeBase(
          nextId('fn'),
          getNextObjectName(existing, 'function'),
          input,
          pickColor(existing),
          findSliderDeps(norm, existing),
          exprToLatex(norm),
        ),
        kind: 'function',
        expr: norm,
        variable: 'x',
        lineWidth: defaultLineWidth,
      };
      return { created: [fnObj] };
    }

    const normLhs = normalizeMathText(lhsRaw);
    const normRhs = normalizeMathText(rhsRaw);
    if (!isValidMathExpr(normLhs) || !isValidMathExpr(normRhs)) {
      return { created: [], error: '방정식/부등식 문법을 확인해 주세요.' };
    }

    const imp: ImplicitObject = {
      ...makeBase(
        nextId('imp'),
        getNextObjectName(existing, 'other'),
        input,
        pickColor(existing),
        findSliderDeps(`${normLhs} ${normRhs}`, existing),
        `${exprToLatex(lhsRaw)} ${op} ${exprToLatex(rhsRaw)}`,
      ),
      kind: 'implicit',
      lhsExpr: normLhs,
      rhsExpr: normRhs,
      relation: op,
      lineWidth: defaultLineWidth,
    };
    return { created: [imp] };
  }

  // 10) Default: expression in x (or t) -> FunctionObject
  const exprNorm = normalizeMathText(rhs);
  if (!isValidMathExpr(exprNorm)) {
    return { created: [], error: '수식 문법을 확인해 주세요.' };
  }
  const fnObj: FunctionObject = {
    ...makeBase(
      nextId('fn'),
      explicitName || getNextObjectName(existing, 'function'),
      input,
      pickColor(existing),
      findSliderDeps(exprNorm, existing),
      exprToLatex(exprNorm),
    ),
    kind: 'function',
    expr: exprNorm,
    variable: explicitVar || 'x',
    lineWidth: defaultLineWidth,
  };
  return { created: [fnObj] };
}

function findSliderDeps(expr: string, existing: MathObject[]): string[] {
  const deps: string[] = [];
  for (const o of existing) {
    if (o.kind === 'slider') {
      const reg = new RegExp(`\\b${o.name}\\b`);
      if (reg.test(expr)) deps.push(o.id);
    }
  }
  return deps;
}

function findDynamicDeps(expr: string, existing: MathObject[]): string[] {
  const deps: string[] = [];
  for (const o of existing) {
    if (o.kind === 'slider' || o.kind === 'function') {
      const reg = new RegExp(`\\b${o.name}\\b`);
      if (reg.test(expr)) deps.push(o.id);
    }
  }
  return deps;
}

function parseCommand(
  cmd: string,
  args: string[],
  rawInput: string,
  explicitName: string | undefined,
  existing: MathObject[],
  scope: Record<string, unknown>,
  defaultLineWidth: number,
  defaultPointSize: number,
): ParseResult | null {
  const byName = new Map(existing.map((o) => [o.name, o]));
  const color = pickColor(existing);

  const resolveOrCreatePoint = (arg: string, extraCreated: MathObject[]): PointObject | null => {
    const existingObj = byName.get(arg);
    if (existingObj?.kind === 'point') return existingObj;
    const tup = parsePointTuple(arg, scope);
    if (tup && tup.length === 2) {
      const pt: PointObject = {
        ...makeBase(nextId('pt'), getNextObjectName([...existing, ...extraCreated], 'point'), arg, color),
        kind: 'point',
        def: { type: 'free' },
        x: tup[0],
        y: tup[1],
        size: defaultPointSize,
      };
      extraCreated.push(pt);
      return pt;
    }
    return null;
  };

  if (cmd === 'slider' || cmd === '슬라이더') {
    const min = args[0] ? evalNumeric(args[0], scope) : -5;
    const max = args[1] ? evalNumeric(args[1], scope) : 5;
    const step = args[2] ? evalNumeric(args[2], scope) : 0.1;
    const slider: SliderObject = {
      ...makeBase(nextId('slider'), explicitName || getNextObjectName(existing, 'slider'), rawInput, color),
      kind: 'slider',
      value: (min + max) / 2,
      min,
      max,
      step: step > 0 ? step : 0.1,
      playing: false,
      speed: 1,
      oscillate: true,
    };
    return { created: [slider] };
  }

  const evalBound = (expr: string, fallback: number): number => {
    const val = evalNumeric(expr, scope);
    return Number.isFinite(val) ? val : fallback;
  };

  if (cmd === 'curve' || cmd === '곡선') {
    if (args.length === 5) {
      const xNorm = normalizeMathText(args[0]);
      const yNorm = normalizeMathText(args[1]);
      if (!isValidMathExpr(xNorm) || !isValidMathExpr(yNorm)) {
        return { created: [], error: '매개변수 곡선 수식을 확인해 주세요.' };
      }
      // Curve(x(t), y(t), t, tMin, tMax)
      const obj: ParametricObject = {
        ...makeBase(
          nextId('param'),
          explicitName || getNextObjectName(existing, 'function'),
          rawInput,
          color,
          findSliderDeps(`${xNorm} ${yNorm} ${args[3]} ${args[4]}`, existing),
        ),
        kind: 'parametric',
        xExpr: xNorm,
        yExpr: yNorm,
        param: args[2],
        tMinExpr: normalizeMathText(args[3]),
        tMaxExpr: normalizeMathText(args[4]),
        tMin: evalBound(args[3], 0),
        tMax: evalBound(args[4], Math.PI * 2),
        lineWidth: defaultLineWidth,
      };
      return { created: [obj] };
    }
    if (args.length >= 6) {
      const xNorm = normalizeMathText(args[0]);
      const yNorm = normalizeMathText(args[1]);
      const zNorm = normalizeMathText(args[2]);
      if (!isValidMathExpr(xNorm) || !isValidMathExpr(yNorm) || !isValidMathExpr(zNorm)) {
        return { created: [], error: '3D 곡선 수식을 확인해 주세요.' };
      }
      // 3D curve: Curve(x(t), y(t), z(t), t, tMin, tMax)
      const obj3d: Object3D = {
        ...makeBase(
          nextId('c3d'),
          explicitName || getNextObjectName(existing, 'function'),
          rawInput,
          color,
          findSliderDeps(`${xNorm} ${yNorm} ${zNorm}`, existing),
        ),
        kind: 'object3d',
        subKind: 'curve3d',
        xExpr: xNorm,
        yExpr: yNorm,
        zExpr: zNorm,
        uMin: evalBound(args[4], 0),
        uMax: evalBound(args[5], Math.PI * 2),
      };
      return { created: [obj3d], switchView: '3d' };
    }
  }

  if (cmd === 'surface' || cmd === '곡면') {
    if (args.length >= 9) {
      const xNorm = normalizeMathText(args[0]);
      const yNorm = normalizeMathText(args[1]);
      const zNorm = normalizeMathText(args[2]);
      if (!isValidMathExpr(xNorm) || !isValidMathExpr(yNorm) || !isValidMathExpr(zNorm)) {
        return { created: [], error: '3D 곡면 수식을 확인해 주세요.' };
      }
      const obj3d: Object3D = {
        ...makeBase(
          nextId('surf'),
          explicitName || getNextObjectName(existing, 'function'),
          rawInput,
          color,
          findSliderDeps(`${xNorm} ${yNorm} ${zNorm}`, existing),
        ),
        kind: 'object3d',
        subKind: 'parametricSurface',
        xExpr: xNorm,
        yExpr: yNorm,
        zExpr: zNorm,
        uMin: evalBound(args[4], 0),
        uMax: evalBound(args[5], 2),
        vMin: evalBound(args[7], 0),
        vMax: evalBound(args[8], Math.PI * 2),
      };
      return { created: [obj3d], switchView: '3d' };
    }
  }

  if (cmd === 'sphere' || cmd === '구') {
    const center = parsePointTuple(args[0], scope) || (() => {
      const p = byName.get(args[0]);
      if (p?.kind === 'object3d' && p.coords) return p.coords;
      return [0, 0, 0];
    })();
    const radius = evalNumeric(args[1] || '2', scope);
    const obj3d: Object3D = {
      ...makeBase(nextId('sph'), explicitName || getNextObjectName(existing, 'other'), rawInput, color),
      kind: 'object3d',
      subKind: 'sphere',
      coords: [center[0], center[1], center[2] ?? 0],
      radius: Number.isFinite(radius) ? radius : 2,
    };
    return { created: [obj3d], switchView: '3d' };
  }

  if (cmd === 'cylinder' || cmd === 'cone' || cmd === '원기둥' || cmd === '원뿔') {
    const p1 = parsePointTuple(args[0], scope) || [0, 0, 0];
    const p2 = parsePointTuple(args[1], scope) || [0, 0, 3];
    const radius = evalNumeric(args[2] || '1.5', scope);
    const obj3d: Object3D = {
      ...makeBase(nextId('solid3d'), explicitName || getNextObjectName(existing, 'other'), rawInput, color),
      kind: 'object3d',
      subKind: cmd === 'cone' || cmd === '원뿔' ? 'cone' : 'cylinder',
      coords: [p1[0], p1[1], p1[2] ?? 0],
      toCoords: [p2[0], p2[1], p2[2] ?? 3],
      radius: Number.isFinite(radius) ? radius : 1.5,
    };
    return { created: [obj3d], switchView: '3d' };
  }

  if (cmd === 'plane' || cmd === '평면') {
    // Support Plane(a, b, c, d) for ax + by + cz = d or Plane(ax+by+cz=d)
    if (args.length === 4) {
      const coeffs = args.map((a) => evalNumeric(a, scope)) as [number, number, number, number];
      if (coeffs.some((v) => !Number.isFinite(v))) {
        return { created: [], error: '평면 계수가 유효하지 않습니다.' };
      }
      const obj3d: Object3D = {
        ...makeBase(nextId('plane'), explicitName || getNextObjectName(existing, 'other'), rawInput, color),
        kind: 'object3d',
        subKind: 'plane',
        planeCoeffs: coeffs,
      };
      return { created: [obj3d], switchView: '3d' };
    }
    if (args.length === 1 && args[0]) {
      const parts = args[0].split('=');
      const diffExpr = parts.length === 2 ? `(${parts[0]}) - (${parts[1]})` : parts[0];
      const evalAt = (x: number, y: number, z: number) =>
        evalNumeric(diffExpr, { ...scope, x, y, z });
      const d0 = evalAt(0, 0, 0);
      const a = evalAt(1, 0, 0) - d0;
      const b = evalAt(0, 1, 0) - d0;
      const c = evalAt(0, 0, 1) - d0;
      const d = -d0;
      if (
        !Number.isFinite(a) ||
        !Number.isFinite(b) ||
        !Number.isFinite(c) ||
        !Number.isFinite(d) ||
        Math.hypot(a, b, c) < 1e-9
      ) {
        return { created: [], error: '유효한 평면 방정식(ax + by + cz = d)을 입력하세요.' };
      }
      const obj3d: Object3D = {
        ...makeBase(nextId('plane'), explicitName || getNextObjectName(existing, 'other'), rawInput, color),
        kind: 'object3d',
        subKind: 'plane',
        planeCoeffs: [a, b, c, d],
        expr: args[0],
      };
      return { created: [obj3d], switchView: '3d' };
    }
  }

  if (cmd === 'line' || cmd === 'segment' || cmd === 'ray' || cmd === 'vector' || cmd === '직선' || cmd === '선분' || cmd === '반직선' || cmd === '벡터') {
    const extra: MathObject[] = [];
    let aPt: PointObject | null = null;
    let bPt: PointObject | null = null;
    if ((cmd === 'vector' || cmd === '벡터') && args.length === 1) {
      aPt = resolveOrCreatePoint('(0, 0)', extra);
      bPt = resolveOrCreatePoint(args[0], extra);
    } else if (args.length >= 2) {
      aPt = resolveOrCreatePoint(args[0], extra);
      bPt = resolveOrCreatePoint(args[1], extra);
    }
    if (!aPt || !bPt) return { created: [], error: '두 점을 찾을 수 없습니다.' };
    const subKind =
      cmd === 'segment' || cmd === '선분'
        ? 'segment'
        : cmd === 'ray' || cmd === '반직선'
          ? 'ray'
          : cmd === 'vector' || cmd === '벡터'
            ? 'vector'
            : 'line';
    const line: LineObject = {
      ...makeBase(nextId('line'), explicitName || getNextObjectName([...existing, ...extra], 'line'), rawInput, color, [aPt.id, bPt.id]),
      kind: 'line',
      subKind,
      def: { type: 'twoPoints', aId: aPt.id, bId: bPt.id },
      a: 0,
      b: 1,
      c: 0,
      lineWidth: defaultLineWidth,
    };
    return { created: [...extra, line] };
  }

  if (cmd === 'perpendicularline' || cmd === 'parallelline' || cmd === '수선' || cmd === '평행선') {
    const extra: MathObject[] = [];
    const pt = resolveOrCreatePoint(args[0], extra);
    const line = byName.get(args[1]);
    if (!pt || line?.kind !== 'line') return { created: [], error: '점과 직선을 지정하세요.' };
    const subKind = cmd === 'perpendicularline' || cmd === '수선' ? 'perpendicular' : 'parallel';
    const obj: LineObject = {
      ...makeBase(nextId('line'), explicitName || getNextObjectName([...existing, ...extra], 'line'), rawInput, color, [pt.id, line.id]),
      kind: 'line',
      subKind,
      def: { type: subKind, pointId: pt.id, targetId: line.id },
      a: 0,
      b: 1,
      c: 0,
      lineWidth: defaultLineWidth,
    };
    return { created: [...extra, obj] };
  }

  if (cmd === 'perpendicularbisector' || cmd === '수직이등분선') {
    const extra: MathObject[] = [];
    const a = resolveOrCreatePoint(args[0], extra);
    const b = args[1] ? resolveOrCreatePoint(args[1], extra) : null;
    if (!a) return { created: [], error: '두 점을 지정하세요.' };
    const obj: LineObject = {
      ...makeBase(nextId('line'), explicitName || getNextObjectName([...existing, ...extra], 'line'), rawInput, color, b ? [a.id, b.id] : [a.id]),
      kind: 'line',
      subKind: 'perpBisector',
      def: { type: 'perpBisector', aId: a.id, bId: b?.id },
      a: 0,
      b: 1,
      c: 0,
      lineWidth: defaultLineWidth,
    };
    return { created: [...extra, obj] };
  }

  if (cmd === 'midpoint' || cmd === '중점') {
    const extra: MathObject[] = [];
    const a = resolveOrCreatePoint(args[0], extra);
    const b = resolveOrCreatePoint(args[1], extra);
    if (!a || !b) return { created: [], error: '두 점을 지정하세요.' };
    const pt: PointObject = {
      ...makeBase(nextId('pt'), explicitName || getNextObjectName([...existing, ...extra], 'point'), rawInput, color, [a.id, b.id]),
      kind: 'point',
      def: { type: 'midpoint', aId: a.id, bId: b.id },
      x: 0,
      y: 0,
      size: defaultPointSize,
    };
    return { created: [...extra, pt] };
  }

  if (cmd === 'circle' || cmd === '원') {
    const extra: MathObject[] = [];
    if (args.length === 2) {
      const center = resolveOrCreatePoint(args[0], extra);
      if (!center) return { created: [], error: '중심을 찾을 수 없습니다.' };
      const through = byName.get(args[1]);
      if (through?.kind === 'point') {
        const c: CircleObject = {
          ...makeBase(nextId('circ'), explicitName || getNextObjectName([...existing, ...extra], 'circle'), rawInput, color, [center.id, through.id]),
          kind: 'circle',
          def: { type: 'centerPoint', centerId: center.id, throughId: through.id },
          cx: 0,
          cy: 0,
          r: 1,
          lineWidth: defaultLineWidth,
        };
        return { created: [...extra, c] };
      }
      const normRadius = normalizeMathText(args[1]);
      const c: CircleObject = {
        ...makeBase(
          nextId('circ'),
          explicitName || getNextObjectName([...existing, ...extra], 'circle'),
          rawInput,
          color,
          [center.id, ...findSliderDeps(normRadius, existing)],
        ),
        kind: 'circle',
        def: { type: 'centerRadius', centerId: center.id, radiusExpr: normRadius },
        cx: 0,
        cy: 0,
        r: 1,
        lineWidth: defaultLineWidth,
      };
      return { created: [...extra, c] };
    }
    if (args.length === 3) {
      const a = resolveOrCreatePoint(args[0], extra);
      const b = resolveOrCreatePoint(args[1], extra);
      const cPt = resolveOrCreatePoint(args[2], extra);
      if (!a || !b || !cPt) return { created: [], error: '세 점을 지정하세요.' };
      const c: CircleObject = {
        ...makeBase(nextId('circ'), explicitName || getNextObjectName([...existing, ...extra], 'circle'), rawInput, color, [a.id, b.id, cPt.id]),
        kind: 'circle',
        def: { type: 'threePoints', aId: a.id, bId: b.id, cId: cPt.id },
        cx: 0,
        cy: 0,
        r: 1,
        lineWidth: defaultLineWidth,
      };
      return { created: [...extra, c] };
    }
  }

  if (cmd === 'polygon' || cmd === '다각형') {
    const extra: MathObject[] = [];
    const pts: PointObject[] = [];
    for (const arg of args) {
      const p = resolveOrCreatePoint(arg, extra);
      if (!p) return { created: [], error: `점 ${arg}를 찾을 수 없습니다.` };
      pts.push(p);
    }
    if (pts.length < 3) return { created: [], error: '최소 3개의 점이 필요합니다.' };
    const poly: PolygonObject = {
      ...makeBase(nextId('poly'), explicitName || getNextObjectName([...existing, ...extra], 'polygon'), rawInput, color, pts.map((p) => p.id)),
      kind: 'polygon',
      vertexIds: pts.map((p) => p.id),
      vertices: [],
      area: 0,
      perimeter: 0,
      lineWidth: defaultLineWidth,
    };
    return { created: [...extra, poly] };
  }

  if (cmd === 'intersect' || cmd === '교점') {
    const o1 = byName.get(args[0]);
    const o2 = byName.get(args[1]);
    if (!o1 || !o2) return { created: [], error: '두 객체를 찾을 수 없습니다.' };
    const pts: PointObject[] = [];
    // Probe how many intersection points currently exist (create up to 4 slots or exact count)
    const tempPt: PointObject = {
      ...makeBase(nextId('pt'), explicitName || getNextObjectName(existing, 'point'), rawInput, color, [o1.id, o2.id]),
      kind: 'point',
      def: { type: 'intersect', obj1Id: o1.id, obj2Id: o2.id, index: 0 },
      x: 0,
      y: 0,
      size: defaultPointSize,
    };
    // Test indices 0..5 via evaluator
    for (let idx = 0; idx < 6; idx++) {
      const candidate: PointObject = {
        ...tempPt,
        id: nextId('pt'),
        name: getNextObjectName([...existing, ...pts], 'point'),
        def: { type: 'intersect', obj1Id: o1.id, obj2Id: o2.id, index: idx },
      };
      const evaled = recomputeAllObjects([...existing, candidate]);
      const found = evaled[evaled.length - 1] as PointObject;
      if (Number.isFinite(found.x) && Number.isFinite(found.y)) {
        pts.push(found);
      } else {
        break;
      }
    }
    if (pts.length === 0) return { created: [tempPt] }; // keeps symbolic intersection in case slider moves into place
    return { created: pts };
  }

  if (cmd === 'derivative' || cmd === 'diff' || cmd === '미분') {
    const target = byName.get(args[0]);
    const expr = target?.kind === 'function' ? target.expr : args[0];
    const order = args[1] ? Number(args[1]) || 1 : 1;
    const res = computeSymbolicDerivative(expr, 'x', order);
    if (!res.plotExpr) return { created: [], error: res.error || '미분 오류' };
    const fnObj: FunctionObject = {
      ...makeBase(
        nextId('fn'),
        explicitName || (target ? `${target.name}'` : getNextObjectName(existing, 'function')),
        rawInput,
        color,
        target ? [target.id] : [],
        res.outputLatex,
      ),
      kind: 'function',
      expr: res.plotExpr,
      variable: 'x',
      derivativeOfId: target?.id,
      derivativeOrder: order,
      lineWidth: defaultLineWidth,
      lineStyle: 'dashed',
    };
    return { created: [fnObj] };
  }

  if (cmd === 'integral' || cmd === '적분') {
    const target = byName.get(args[0]);
    if (args.length >= 3 && target?.kind === 'function') {
      const aNorm = normalizeMathText(args[1]);
      const bNorm = normalizeMathText(args[2]);
      const intObj: IntegralObject = {
        ...makeBase(
          nextId('int'),
          explicitName || getNextObjectName(existing, 'other'),
          rawInput,
          color,
          [target.id, ...findSliderDeps(`${aNorm} ${bNorm}`, existing)],
        ),
        kind: 'integral',
        targetId: target.id,
        aExpr: aNorm,
        bExpr: bNorm,
        aVal: 0,
        bVal: 1,
        areaValue: 0,
        opacity: 0.28,
      };
      return { created: [intObj] };
    }
    const expr = target?.kind === 'function' ? target.expr : args[0];
    const res = computeSymbolicIntegral(expr, 'x');
    if (!res.plotExpr) return { created: [], error: res.error || '적분 오류' };
    const fnObj: FunctionObject = {
      ...makeBase(nextId('fn'), explicitName || getNextObjectName(existing, 'function'), rawInput, color, target ? [target.id] : [], res.outputLatex),
      kind: 'function',
      expr: res.plotExpr,
      variable: 'x',
      integralOfId: target?.id,
      lineWidth: defaultLineWidth,
    };
    return { created: [fnObj] };
  }

  if (cmd === 'tangent' || cmd === '접선') {
    const target = byName.get(args[1]);
    const pt = byName.get(args[0]);
    if (!target) return { created: [], error: '접선을 그릴 함수 또는 원을 지정하세요.' };
    const xNorm = normalizeMathText(args[0]);
    const deps = pt ? [pt.id, target.id] : [target.id, ...findSliderDeps(xNorm, existing)];
    const line: LineObject = {
      ...makeBase(nextId('tan'), explicitName || getNextObjectName(existing, 'line'), rawInput, color, deps),
      kind: 'line',
      subKind: 'tangent',
      def: { type: 'tangent', pointOrX: pt ? pt.id : xNorm, targetId: target.id, index: 0 },
      a: 0,
      b: 1,
      c: 0,
      lineWidth: defaultLineWidth,
    };
    return { created: [line] };
  }

  if (cmd === 'root' || cmd === 'roots' || cmd === '근') {
    const target = byName.get(args[0]);
    if (target?.kind !== 'function') return { created: [], error: '함수 이름을 지정하세요.' };
    const pts: PointObject[] = [];
    for (let i = 0; i < 6; i++) {
      const candidate: PointObject = {
        ...makeBase(nextId('pt'), getNextObjectName([...existing, ...pts], 'point'), rawInput, color, [target.id]),
        kind: 'point',
        def: { type: 'root', targetId: target.id, index: i, aExpr: args[1], bExpr: args[2] },
        x: 0,
        y: 0,
        size: defaultPointSize,
      };
      const evaled = recomputeAllObjects([...existing, candidate]);
      const found = evaled[evaled.length - 1] as PointObject;
      if (Number.isFinite(found.x)) pts.push(found);
      else break;
    }
    return { created: pts.length ? pts : [], error: pts.length ? undefined : '보이는 구간에서 실근을 찾지 못했습니다.' };
  }

  if (cmd === 'extremum' || cmd === '극값') {
    const target = byName.get(args[0]);
    if (target?.kind !== 'function') return { created: [], error: '함수 이름을 지정하세요.' };
    const pts: PointObject[] = [];
    for (let i = 0; i < 6; i++) {
      const candidate: PointObject = {
        ...makeBase(nextId('pt'), getNextObjectName([...existing, ...pts], 'point'), rawInput, color, [target.id]),
        kind: 'point',
        def: { type: 'extremum', targetId: target.id, index: i },
        x: 0,
        y: 0,
        size: defaultPointSize,
      };
      const evaled = recomputeAllObjects([...existing, candidate]);
      const found = evaled[evaled.length - 1] as PointObject;
      if (Number.isFinite(found.x)) pts.push(found);
      else break;
    }
    return { created: pts.length ? pts : [], error: pts.length ? undefined : '극값을 찾지 못했습니다.' };
  }

  if (cmd === 'distance' || cmd === '거리') {
    const a = byName.get(args[0]);
    const b = byName.get(args[1]);
    if (a?.kind !== 'point' || b?.kind !== 'point') return { created: [], error: '두 점을 지정하세요.' };
    const m: MeasurementObject = {
      ...makeBase(nextId('meas'), explicitName || getNextObjectName(existing, 'other'), rawInput, color, [a.id, b.id]),
      kind: 'measurement',
      measureKind: 'distance',
      def: { type: 'distance', aId: a.id, bId: b.id },
      value: 0,
      text: '',
    };
    return { created: [m] };
  }

  if (cmd === 'angle' || cmd === '각도') {
    const a = byName.get(args[0]);
    const b = byName.get(args[1]);
    const c = byName.get(args[2]);
    if (a?.kind !== 'point' || b?.kind !== 'point' || c?.kind !== 'point') {
      return { created: [], error: '세 점(A, B, C)을 지정하세요.' };
    }
    const m: MeasurementObject = {
      ...makeBase(nextId('meas'), explicitName || getNextObjectName(existing, 'other'), rawInput, color, [a.id, b.id, c.id]),
      kind: 'measurement',
      measureKind: 'angle',
      def: { type: 'angle', aId: a.id, bId: b.id, cId: c.id },
      value: 0,
      text: '',
    };
    return { created: [m] };
  }

  if (cmd === 'fitline' || cmd === 'fitpoly' || cmd === 'fitexp') {
    const listObj = byName.get(args[0]);
    const pts =
      listObj?.kind === 'pointList'
        ? listObj.points
        : parsePointListLiteral(args[0], scope);
    if (!pts || pts.length < 2) return { created: [], error: '점 목록이 필요합니다. 예: FitLine({(1,2),(2,4)})' };
    const reg =
      cmd === 'fitline'
        ? fitLinearRegression(pts)
        : cmd === 'fitexp'
          ? fitExponentialRegression(pts)
          : fitPolynomialRegression(pts, Number(args[1] || 2));
    if (!reg) return { created: [], error: '회귀식을 계산할 수 없습니다.' };
    const fnObj: FunctionObject = {
      ...makeBase(nextId('fit'), explicitName || getNextObjectName(existing, 'function'), rawInput, color, [], `${reg.latex}\\;(R^2=${reg.rSquared.toFixed(3)})`),
      kind: 'function',
      expr: reg.expr,
      variable: 'x',
      lineWidth: defaultLineWidth,
    };
    return { created: [fnObj] };
  }

  return null;
}

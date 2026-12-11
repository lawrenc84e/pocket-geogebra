import { describe, expect, it } from 'vitest';
import { createBaseScope, evalNumeric, makeScalarEvaluator, normalizeMathText } from '../expression';
import { evaluateCAS } from '../cas';
import { parseInputToObjects } from '../commandParser';
import { recomputeAllObjects } from '../evaluator';
import { fitLinearRegression, fitPolynomialRegression } from '../regression';
import { binomialPMF, chiSquareCDF, inverseCDF, normalCDF, studentTCDF } from '../probability';
import { extractPointsFromColumns, recomputeSpreadsheet } from '../spreadsheet';
import { buildPresetObjects, PRESETS } from '../../data/presets';
import type {
  IntegralObject,
  LineObject,
  MathObject,
  Object3D,
  ParametricObject,
  PointObject,
  PolygonObject,
} from '../../types/math';

describe('Math Expression Engine', () => {
  it('normalizes Unicode math symbols and evaluates accurately', () => {
    expect(normalizeMathText('2π + √(9) − θ')).toBe('2pi + sqrt(9) - theta');
    const scope = createBaseScope({ theta: Math.PI / 2 });
    expect(evalNumeric('sin(theta) + ln(e^2) + log10(100)', scope)).toBeCloseTo(5, 6);
  });
});

describe('Symbolic CAS Engine', () => {
  it('computes symbolic derivatives, integrals, solve, factor, limit, and taylor', () => {
    const diff = evaluateCAS('Derivative(x^3 + sin(2*x))');
    expect(diff.error).toBeUndefined();
    expect(diff.outputText).toContain('3*x^2');
    expect(diff.outputText).toContain('cos(2*x)');

    const defint = evaluateCAS('Integral(x^2, 0, 3)');
    expect(defint.error).toBeUndefined();
    expect(Number(defint.numericText)).toBeCloseTo(9, 4);

    const solved = evaluateCAS('Solve(x^2 - 5*x + 6 = 0, x)');
    expect(solved.outputText).toContain('2');
    expect(solved.outputText).toContain('3');

    const factored = evaluateCAS('Factor(x^2 - 9)');
    expect(factored.outputText).toContain('x');

    const lim = evaluateCAS('Limit(sin(x)/x, x, 0)');
    expect(lim.outputText).toBe('1');

    const taylor = evaluateCAS('Taylor(sin(x), x, 0, 3)');
    expect(taylor.outputText).toContain('x');
  });
});

describe('2D Geometry & Dependency Graph', () => {
  it('builds points, midpoint, circle, intersections, and polygon area reactively', () => {
    let objs: MathObject[] = [];
    const commands = [
      'A = (0, 0)',
      'B = (4, 0)',
      'C = (0, 3)',
      'M = Midpoint(A, B)',
      'Polygon(A, B, C)',
      'Circle(A, 5)',
      'l = Line(B, C)',
    ];
    for (const cmd of commands) {
      const res = parseInputToObjects(cmd, objs);
      expect(res.error).toBeUndefined();
      objs = recomputeAllObjects([...objs, ...res.created]);
    }

    const M = objs.find((o) => o.name === 'M') as PointObject;
    expect(M.x).toBeCloseTo(2, 6);
    expect(M.y).toBeCloseTo(0, 6);

    const poly = objs.find((o) => o.kind === 'polygon') as PolygonObject;
    expect(poly.area).toBeCloseTo(6, 6);
    expect(poly.perimeter).toBeCloseTo(12, 6);

    // Move point C to (0, 6) and ensure polygon area & midpoint stay consistent
    objs = recomputeAllObjects(
      objs.map((o) => (o.name === 'C' && o.kind === 'point' ? { ...o, y: 6 } : o)),
    );
    const poly2 = objs.find((o) => o.kind === 'polygon') as PolygonObject;
    expect(poly2.area).toBeCloseTo(12, 6);
  });

  it('computes line-circle intersections', () => {
    let objs: MathObject[] = [];
    for (const cmd of ['O = (0,0)', 'c = Circle(O, 5)', 'A = (-6, 3)', 'B = (6, 3)', 'l = Line(A, B)', 'Intersect(c, l)']) {
      const res = parseInputToObjects(cmd, objs);
      objs = recomputeAllObjects([...objs, ...res.created]);
    }
    const pts = objs.filter((o): o is PointObject => o.kind === 'point' && o.def.type === 'intersect');
    expect(pts.length).toBe(2);
    const xs = pts.map((p) => p.x).sort((a, b) => a - b);
    expect(xs[0]).toBeCloseTo(-4, 4);
    expect(xs[1]).toBeCloseTo(4, 4);
  });
});

describe('Regression, Probability & Spreadsheet', () => {
  it('fits linear and quadratic models accurately', () => {
    const lin = fitLinearRegression([
      { x: 1, y: 3 },
      { x: 2, y: 5 },
      { x: 3, y: 7 },
    ]);
    expect(lin).not.toBeNull();
    expect(lin!.coeffs[1]).toBeCloseTo(2, 5);
    expect(lin!.coeffs[0]).toBeCloseTo(1, 5);
    expect(lin!.rSquared).toBeCloseTo(1, 5);

    const quad = fitPolynomialRegression(
      [
        { x: -1, y: 1 },
        { x: 0, y: 0 },
        { x: 1, y: 1 },
        { x: 2, y: 4 },
      ],
      2,
    );
    expect(quad!.rSquared).toBeCloseTo(1, 5);
  });

  it('computes probability CDFs and inverse quantiles', () => {
    expect(normalCDF(0, 0, 1)).toBeCloseTo(0.5, 5);
    expect(normalCDF(1.96, 0, 1)).toBeCloseTo(0.975, 3);
    expect(inverseCDF('normal', { mu: 0, sigma: 1 }, 0.975)).toBeCloseTo(1.96, 2);
    expect(studentTCDF(0, 5)).toBeCloseTo(0.5, 5);
    expect(chiSquareCDF(3.841, 1)).toBeCloseTo(0.95, 2);
    expect(binomialPMF(2, 4, 0.5)).toBeCloseTo(6 / 16, 6);
  });

  it('evaluates spreadsheet formulas and extracts points', () => {
    const sheet = recomputeSpreadsheet({
      A1: { raw: '1', value: null },
      A2: { raw: '2', value: null },
      A3: { raw: '3', value: null },
      B1: { raw: '=A1*2', value: null },
      B2: { raw: '=A2*2', value: null },
      B3: { raw: '=A3*2', value: null },
      C1: { raw: '=SUM(B1:B3)', value: null },
      C2: { raw: '=MEAN(A1:A3)', value: null },
    });
    expect(sheet.B2.value).toBe(4);
    expect(sheet.C1.value).toBe(12);
    expect(sheet.C2.value).toBe(2);
    expect(extractPointsFromColumns(sheet, 'A', 'B')).toEqual([
      { x: 1, y: 2 },
      { x: 2, y: 4 },
      { x: 3, y: 6 },
    ]);
  });

  it('builds all built-in presets cleanly with valid dynamic evaluations', () => {
    for (const preset of PRESETS) {
      const objs = buildPresetObjects(preset.commands);
      expect(objs.length).toBe(preset.commands.length);
      for (const o of objs) {
        expect(o.undefinedReason).toBeUndefined();
      }
    }
    const calcObjs = buildPresetObjects(PRESETS[0].commands);
    const pt = calcObjs.find((o) => o.name === 'P') as PointObject;
    expect(pt.x).toBeCloseTo(1.2, 4);
    expect(pt.y).toBeCloseTo(0.25 * 1.2 ** 3 - 1.2 + 1, 4);
    const tan = calcObjs.find((o) => o.kind === 'line' && o.subKind === 'tangent') as LineObject;
    expect(tan.slope).toBeCloseTo(0.75 * 1.2 ** 2 - 1, 3);
    const integral = calcObjs.find((o) => o.kind === 'integral') as IntegralObject;
    expect(integral.areaValue).toBeCloseTo(3, 3);
  });
});

describe('Audit Regression Checks', () => {
  it('returns clean parse errors for invalid math syntax and safe NaN from scalar evaluator', () => {
    const parsed = parseInputToObjects('f(x) = 2x +', []);
    expect(parsed.created.length).toBe(0);
    expect(parsed.error).toBeDefined();

    const safeFn = makeScalarEvaluator('2x +', 'x', createBaseScope());
    expect(Number.isNaN(safeFn(2))).toBe(true);
  });

  it('preserves 0 bounds on parametric Curve(...) definitions', () => {
    const res = parseInputToObjects('Curve(cos(t), sin(t), t, -pi, 0)', []);
    expect(res.error).toBeUndefined();
    const curve = res.created[0] as ParametricObject;
    expect(curve.tMin).toBeCloseTo(-Math.PI, 6);
    expect(curve.tMax).toBe(0);
  });

  it('parses Plane(ax + by + cz = d) equation coefficients accurately', () => {
    const res = parseInputToObjects('Plane(x + 2*y - z = 4)', []);
    expect(res.error).toBeUndefined();
    const plane = res.created[0] as Object3D;
    expect(plane.planeCoeffs).toEqual([1, 2, -1, 4]);
  });

  it('moves onObject points along y = -x without collapsing to origin', () => {
    let objs: MathObject[] = [];
    for (const cmd of ['A = (0, 0)', 'B = (1, -1)', 'l = Line(A, B)']) {
      const r = parseInputToObjects(cmd, objs);
      objs = recomputeAllObjects([...objs, ...r.created]);
    }
    const line = objs.find((o) => o.kind === 'line') as LineObject;
    const onPt: PointObject = {
      id: 'pt_on_line',
      name: 'P',
      rawInput: '',
      color: '#2563eb',
      visible: true,
      labelMode: 'name',
      lineWidth: 2,
      lineStyle: 'solid',
      opacity: 1,
      dependencies: [line.id],
      kind: 'point',
      def: { type: 'onObject', targetId: line.id, param: 2 },
      x: 0,
      y: 0,
      size: 5,
    };
    const evaluated = recomputeAllObjects([...objs, onPt]);
    const p = evaluated.find((o) => o.id === 'pt_on_line') as PointObject;
    expect(Math.hypot(p.x, p.y)).toBeCloseTo(2, 5);
    expect(p.x).toBeCloseTo(-p.y, 5);
  });

  it('does not misparse compound CAS expressions as a single command call', () => {
    const res = evaluateCAS('factor(x^2 - 1) + factor(x^2 - 4)');
    expect(res.error).toBeUndefined();
    expect(res.outputText).not.toContain('factor(');
  });
});

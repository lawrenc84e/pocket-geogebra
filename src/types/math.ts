export type ViewMode = '2d' | '3d' | 'cas' | 'probability' | 'spreadsheet';

export type ThemeMode = 'light' | 'dark' | 'oled' | 'blueprint';
export type GridMode = 'majorMinor' | 'major' | 'polar' | 'none';
export type SnapMode = 'auto' | 'grid' | 'off';
export type SheetSnap = 'peek' | 'half' | 'full';
export type Handedness = 'right' | 'left';
export type AngleUnit = 'rad' | 'deg';

export type ToolId =
  | 'move'
  | 'point'
  | 'intersect'
  | 'midpoint'
  | 'line'
  | 'segment'
  | 'ray'
  | 'vector'
  | 'perpendicular'
  | 'parallel'
  | 'perpBisector'
  | 'angleBisector'
  | 'tangent'
  | 'circleCenterPoint'
  | 'circleCenterRadius'
  | 'circleThreePoints'
  | 'polygon'
  | 'regularPolygon'
  | 'angle'
  | 'distance'
  | 'area'
  | 'reflectLine'
  | 'rotatePoint'
  | 'slider'
  | 'delete';

export interface Vec2 {
  x: number;
  y: number;
}

export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

export interface BaseMathObject {
  id: string;
  name: string;
  rawInput: string;
  color: string;
  visible: boolean;
  labelMode: 'name' | 'value' | 'nameValue' | 'hidden';
  lineWidth: number;
  lineStyle: 'solid' | 'dashed' | 'dotted';
  opacity: number;
  dependencies: string[];
  latex?: string;
  error?: string;
  undefinedReason?: string;
}

export interface SliderObject extends BaseMathObject {
  kind: 'slider';
  value: number;
  min: number;
  max: number;
  step: number;
  playing: boolean;
  speed: number;
  oscillate: boolean;
}

export type PointDef =
  | { type: 'free'; xExpr?: string; yExpr?: string }
  | { type: 'onObject'; targetId: string; param: number }
  | { type: 'intersect'; obj1Id: string; obj2Id: string; index: number }
  | { type: 'midpoint'; aId: string; bId: string }
  | { type: 'root'; targetId: string; index: number; aExpr?: string; bExpr?: string }
  | { type: 'extremum'; targetId: string; index: number }
  | { type: 'reflect'; targetId: string; mirrorId: string }
  | { type: 'rotate'; targetId: string; centerId: string; angleExpr: string }
  | { type: 'translate'; targetId: string; vectorId: string };

export interface PointObject extends BaseMathObject {
  kind: 'point';
  def: PointDef;
  x: number;
  y: number;
  size: number;
  fixed?: boolean;
  showTrace?: boolean;
  traceHistory?: Vec2[];
}

export interface FunctionObject extends BaseMathObject {
  kind: 'function';
  expr: string;
  variable: string;
  domainMin?: number;
  domainMax?: number;
  derivativeOfId?: string;
  derivativeOrder?: number;
  integralOfId?: string;
}

export interface ParametricObject extends BaseMathObject {
  kind: 'parametric';
  xExpr: string;
  yExpr: string;
  param: string;
  tMinExpr: string;
  tMaxExpr: string;
  tMin: number;
  tMax: number;
}

export interface PolarObject extends BaseMathObject {
  kind: 'polar';
  rExpr: string;
  thetaMinExpr: string;
  thetaMaxExpr: string;
  thetaMin: number;
  thetaMax: number;
}

export type RelationOp = '=' | '<' | '<=' | '>' | '>=';

export interface ImplicitObject extends BaseMathObject {
  kind: 'implicit';
  lhsExpr: string;
  rhsExpr: string;
  relation: RelationOp;
}

export type LineSubKind =
  | 'line'
  | 'segment'
  | 'ray'
  | 'vector'
  | 'perpendicular'
  | 'parallel'
  | 'perpBisector'
  | 'angleBisector'
  | 'tangent';

export type LineDef =
  | { type: 'twoPoints'; aId: string; bId: string }
  | { type: 'perpendicular'; pointId: string; targetId: string }
  | { type: 'parallel'; pointId: string; targetId: string }
  | { type: 'perpBisector'; aId: string; bId?: string }
  | { type: 'angleBisector'; aId: string; bId: string; cId: string }
  | { type: 'tangent'; pointOrX: string; targetId: string; index?: number }
  | { type: 'equation'; a: number; b: number; c: number };

export interface LineObject extends BaseMathObject {
  kind: 'line';
  subKind: LineSubKind;
  def: LineDef;
  /** ax + by + c = 0 */
  a: number;
  b: number;
  c: number;
  p1?: Vec2;
  p2?: Vec2;
  length?: number;
  slope?: number;
}

export type CircleDef =
  | { type: 'centerPoint'; centerId: string; throughId: string }
  | { type: 'centerRadius'; centerId: string; radiusExpr: string }
  | { type: 'threePoints'; aId: string; bId: string; cId: string }
  | { type: 'equation'; cx: number; cy: number; r: number };

export interface CircleObject extends BaseMathObject {
  kind: 'circle';
  def: CircleDef;
  cx: number;
  cy: number;
  r: number;
}

export interface PolygonObject extends BaseMathObject {
  kind: 'polygon';
  vertexIds: string[];
  vertices: Vec2[];
  area: number;
  perimeter: number;
  regularSides?: number;
}

export interface IntegralObject extends BaseMathObject {
  kind: 'integral';
  targetId: string;
  aExpr: string;
  bExpr: string;
  aVal: number;
  bVal: number;
  areaValue: number;
}

export type MeasureDef =
  | { type: 'distance'; aId: string; bId: string }
  | { type: 'angle'; aId: string; bId: string; cId: string }
  | { type: 'area'; targetId: string }
  | { type: 'slope'; targetId: string };

export interface MeasurementObject extends BaseMathObject {
  kind: 'measurement';
  measureKind: 'angle' | 'distance' | 'area' | 'slope';
  def: MeasureDef;
  value: number;
  text: string;
  anchor?: Vec2;
  angleStart?: number;
  angleSweep?: number;
}

export interface PointListObject extends BaseMathObject {
  kind: 'pointList';
  points: Vec2[];
  connected: boolean;
}

export type Object3DSubKind =
  | 'surface'
  | 'parametricSurface'
  | 'curve3d'
  | 'point3d'
  | 'vector3d'
  | 'line3d'
  | 'sphere'
  | 'plane'
  | 'cylinder'
  | 'cone';

export interface Object3D extends BaseMathObject {
  kind: 'object3d';
  subKind: Object3DSubKind;
  expr?: string;
  xExpr?: string;
  yExpr?: string;
  zExpr?: string;
  uMin?: number;
  uMax?: number;
  vMin?: number;
  vMax?: number;
  coords?: [number, number, number];
  toCoords?: [number, number, number];
  radius?: number;
  height?: number;
  planeCoeffs?: [number, number, number, number]; // ax + by + cz = d
}

export type MathObject =
  | SliderObject
  | PointObject
  | FunctionObject
  | ParametricObject
  | PolarObject
  | ImplicitObject
  | LineObject
  | CircleObject
  | PolygonObject
  | IntegralObject
  | MeasurementObject
  | PointListObject
  | Object3D;

export interface Viewport2D {
  centerX: number;
  centerY: number;
  scale: number; // pixels per math unit
}

export interface Viewport3D {
  theta: number;
  phi: number;
  distance: number;
  target: [number, number, number];
}

export interface CASRow {
  id: string;
  input: string;
  outputText: string;
  outputLatex: string;
  numericText?: string;
  error?: string;
  plottedObjectId?: string;
  timestamp: number;
}

export type DistributionType =
  | 'normal'
  | 'studentT'
  | 'chiSquare'
  | 'fisherF'
  | 'exponential'
  | 'uniform'
  | 'binomial'
  | 'poisson';

export type TailMode = 'left' | 'right' | 'interval' | 'twoTailed';

export interface ProbabilityState {
  distribution: DistributionType;
  params: Record<string, number>;
  tailMode: TailMode;
  lower: number;
  upper: number;
}

export interface SpreadsheetCell {
  raw: string;
  value: number | string | null;
  error?: string;
}

export type SpreadsheetData = Record<string, SpreadsheetCell>;

export interface KeypadKey {
  id: string;
  label: string;
  insert: string;
  cursorBack?: number;
  category?: 'op' | 'fn' | 'cmd' | 'const' | 'var';
  hint?: string;
}

export interface AppSettings {
  theme: ThemeMode;
  accentColor: string;
  gridMode: GridMode;
  showAxes: boolean;
  snapMode: SnapMode;
  snapStep: number;
  loupeEnabled: boolean;
  loupeOffsetPx: number;
  handedness: Handedness;
  angleUnit: AngleUnit;
  decimalPlaces: number;
  fontSizeScale: number;
  pointSize: number;
  lineWidth: number;
  customKeypad: KeypadKey[];
  pinnedTools: ToolId[];
}

export interface ProjectSnapshot {
  version: 1;
  name: string;
  updatedAt: number;
  objects: MathObject[];
  casRows: CASRow[];
  spreadsheet: SpreadsheetData;
  probability: ProbabilityState;
  viewport2D: Viewport2D;
  viewport3D: Viewport3D;
}

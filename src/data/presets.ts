import { AppSettings, KeypadKey, MathObject, ProbabilityState, ToolId } from '../types/math';
import { recomputeAllObjects } from '../engine/evaluator';
import { parseInputToObjects } from '../engine/commandParser';

export const DEFAULT_CUSTOM_KEYS: KeypadKey[] = [
  { id: 'ck1', label: 'x', insert: 'x', category: 'var' },
  { id: 'ck2', label: 'y', insert: 'y', category: 'var' },
  { id: 'ck3', label: 'x²', insert: '^2', category: 'op' },
  { id: 'ck4', label: '√()', insert: 'sqrt()', cursorBack: 1, category: 'fn' },
  { id: 'ck5', label: 'sin()', insert: 'sin()', cursorBack: 1, category: 'fn' },
  { id: 'ck6', label: 'cos()', insert: 'cos()', cursorBack: 1, category: 'fn' },
  { id: 'ck7', label: 'π', insert: 'pi', category: 'const' },
  { id: 'ck8', label: 'f(x)=', insert: 'f(x) = ', category: 'op' },
  { id: 'ck9', label: '미분', insert: 'Derivative()', cursorBack: 1, category: 'cmd' },
  { id: 'ck10', label: '적분', insert: 'Integral()', cursorBack: 1, category: 'cmd' },
  { id: 'ck11', label: '방정식', insert: 'Solve(, x)', cursorBack: 4, category: 'cmd' },
  { id: 'ck12', label: '교점', insert: 'Intersect(, )', cursorBack: 3, category: 'cmd' },
];

export const DEFAULT_PINNED_TOOLS: ToolId[] = [
  'move',
  'point',
  'line',
  'segment',
  'circleCenterPoint',
  'intersect',
  'polygon',
  'angle',
  'delete',
];

export const DEFAULT_SETTINGS: AppSettings = {
  theme: 'dark',
  accentColor: '#3b82f6',
  gridMode: 'majorMinor',
  showAxes: true,
  snapMode: 'auto',
  snapStep: 0.5,
  loupeEnabled: true,
  loupeOffsetPx: 82,
  handedness: 'right',
  angleUnit: 'rad',
  decimalPlaces: 2,
  fontSizeScale: 1,
  pointSize: 5.5,
  lineWidth: 2.5,
  customKeypad: DEFAULT_CUSTOM_KEYS,
  pinnedTools: DEFAULT_PINNED_TOOLS,
};

export const DEFAULT_PROBABILITY: ProbabilityState = {
  distribution: 'normal',
  params: { mu: 0, sigma: 1 },
  tailMode: 'interval',
  lower: -1.96,
  upper: 1.96,
};

export interface PresetItem {
  id: string;
  title: string;
  description: string;
  targetView: '2d' | '3d';
  commands: string[];
}

export const PRESETS: PresetItem[] = [
  {
    id: 'calculus-tangent',
    title: '미적분 · 접선과 정적분',
    description: '슬라이더 a를 움직여 접선 기울기와 정적분 넓이를 확인하세요.',
    targetView: '2d',
    commands: [
      'f(x) = 0.25*x^3 - x + 1',
      'a = 1.2',
      'P = (a, f(a))',
      'Tangent(P, f)',
      'Integral(f, -1.5, 1.5)',
    ],
  },
  {
    id: 'unit-circle',
    title: '단위원 & 삼각함수',
    description: '각도 슬라이더 t에 따라 움직이는 원 위의 점과 직각삼각형',
    targetView: '2d',
    commands: [
      't = 0.8',
      'O = (0, 0)',
      'Circle(O, 3)',
      'P = (3*cos(t), 3*sin(t))',
      'X = (3*cos(t), 0)',
      'Segment(O, P)',
      'Segment(P, X)',
      'Segment(O, X)',
    ],
  },
  {
    id: 'triangle-circumcircle',
    title: '삼각형과 외접원',
    description: '세 꼭짓점 A, B, C를 드래그하면 외접원과 각도가 실시간 변합니다.',
    targetView: '2d',
    commands: [
      'A = (-2, -1)',
      'B = (3, -1)',
      'C = (0.5, 3)',
      'Polygon(A, B, C)',
      'Circle(A, B, C)',
      'Angle(A, B, C)',
    ],
  },
  {
    id: 'wave-3d',
    title: '3D 파동 곡면 & 나선',
    description: '두 손가락 핀치 및 1손가락 드래그로 3D 공간을 회전해 보세요.',
    targetView: '3d',
    commands: [
      'z = sin(x)*cos(y)',
      'Sphere((0, 0, 1.8), 1.1)',
      'Curve(2.2*cos(t), 2.2*sin(t), t/4 - 1.5, t, 0, 4*pi)',
    ],
  },
  {
    id: 'empty',
    title: '빈 작업공간',
    description: '모든 객체를 비우고 새로 시작합니다.',
    targetView: '2d',
    commands: [],
  },
];

export function buildPresetObjects(commands: string[]): MathObject[] {
  let objs: MathObject[] = [];
  for (const cmd of commands) {
    const res = parseInputToObjects(cmd, objs);
    if (res.created.length > 0) {
      objs = recomputeAllObjects([...objs, ...res.created]);
    }
  }
  return objs;
}

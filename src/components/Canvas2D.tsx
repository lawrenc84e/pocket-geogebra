import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  AppSettings,
  CircleObject,
  LineObject,
  MathObject,
  PointObject,
  PolygonObject,
  ToolId,
  Vec2,
  Viewport2D,
} from '../types/math';
import {
  createBaseScope,
  formatNumber,
} from '../engine/expression';
import { buildFunctionEvaluator, getNextObjectName, recomputeAllObjects } from '../engine/evaluator';
import {
  closestPointOnLine,
  distance2D,
  distancePointToLineEquation,
  distancePointToRay,
  distancePointToSegment,
} from '../engine/geometry2d';
import {
  mathToScreen,
  niceGridStep,
  renderScene2D,
  screenToMath,
} from '../engine/canvasRenderer2d';
import { nextId, pickColor } from '../engine/commandParser';

interface Canvas2DProps {
  objects: MathObject[];
  viewport: Viewport2D;
  settings: AppSettings;
  activeTool: ToolId;
  selectedIds: Set<string>;
  onChangeViewport: (vp: Viewport2D) => void;
  onChangeObjects: (objs: MathObject[], recordHistory?: boolean) => void;
  onSelectIds: (ids: Set<string>) => void;
  onRequestRadiusPrompt?: (centerPt: PointObject) => void;
}

interface PendingStep {
  points: PointObject[];
  objs: MathObject[];
}

const TOOL_HINTS: Partial<Record<ToolId, string>> = {
  move: '드래그하여 화면 또는 점을 이동 · 두 손가락 핀치 줌',
  point: '캔버스 또는 곡선 위를 탭하여 점을 찍으세요',
  line: '직선: 두 점을 차례로 선택하거나 찍으세요',
  segment: '선분: 시작점과 끝점을 선택하세요',
  ray: '반직선: 시작점과 방향점을 선택하세요',
  vector: '벡터: 시점과 종점을 선택하세요',
  circleCenterPoint: '원: 중심을 찍은 뒤 원 위의 점을 선택하세요',
  circleCenterRadius: '원(중심+반지름): 중심점을 찍으세요',
  circleThreePoints: '세 점을 지나는 원: 세 점을 차례로 선택하세요',
  intersect: '교점: 두 직선, 원 또는 함수를 순서대로 탭하세요',
  midpoint: '중점: 두 점 또는 선분을 선택하세요',
  perpendicular: '수선: 통과할 점과 기준 직선을 선택하세요',
  parallel: '평행선: 통과할 점과 기준 직선을 선택하세요',
  perpBisector: '수직이등분선: 두 점 또는 선분을 선택하세요',
  angleBisector: '각의 이등분선: 세 점(A → 꼭짓점 B → C)을 선택하세요',
  tangent: '접선: 점(또는 함수 위의 점)과 곡선/원을 선택하세요',
  polygon: '다각형: 꼭짓점을 찍고 첫 점을 다시 누르면 완성됩니다',
  regularPolygon: '정다각형: 두 점을 찍으면 변의 개수를 입력받습니다',
  angle: '각도 측정: 세 점(A → 꼭짓점 B → C)을 선택하세요',
  distance: '길이 측정: 두 점 또는 선분을 선택하세요',
  area: '넓이 측정: 다각형 또는 원을 탭하세요',
  reflectLine: '선대칭: 대칭시킬 점과 기준 직선을 선택하세요',
  rotatePoint: '회전: 회전할 점과 중심점을 차례로 선택하세요',
  delete: '삭제: 지울 객체를 탭하세요',
};

export const Canvas2D: React.FC<Canvas2DProps> = ({
  objects,
  viewport,
  settings,
  activeTool,
  selectedIds,
  onChangeViewport,
  onChangeObjects,
  onSelectIds,
  onRequestRadiusPrompt,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const loupeCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);

  const [size, setSize] = useState({ w: 800, h: 600 });
  const [hoveredId, setHoveredId] = useState<string | null>(null);
  const [pending, setPending] = useState<PendingStep>({ points: [], objs: [] });
  const [loupeState, setLoupeState] = useState<{
    active: boolean;
    screenX: number;
    screenY: number;
    mathX: number;
    mathY: number;
    snapLabel: string | null;
  } | null>(null);

  // Reset pending construction when switching tools
  useEffect(() => {
    setPending({ points: [], objs: [] });
  }, [activeTool]);

  // Observe container size
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const ro = new ResizeObserver((entries) => {
      for (const entry of entries) {
        const cr = entry.contentRect;
        if (cr.width > 0 && cr.height > 0) {
          setSize({ w: cr.width, h: cr.height });
        }
      }
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // Render main canvas + loupe canvas
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const dpr = window.devicePixelRatio || 1;
    canvas.width = Math.round(size.w * dpr);
    canvas.height = Math.round(size.h * dpr);
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    renderScene2D(ctx, size.w, size.h, viewport, objects, settings, {
      selectedIds,
      hoveredId,
      pendingPoints: pending.points.map((p) => ({ x: p.x, y: p.y })),
      previewCursor: loupeState ? { x: loupeState.mathX, y: loupeState.mathY } : null,
      snapLabel: loupeState?.snapLabel,
    });

    if (loupeState?.active && settings.loupeEnabled && loupeCanvasRef.current) {
      const lc = loupeCanvasRef.current;
      const lSize = 112;
      lc.width = Math.round(lSize * dpr);
      lc.height = Math.round(lSize * dpr);
      const lctx = lc.getContext('2d');
      if (lctx) {
        lctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        const zoomVp: Viewport2D = {
          centerX: loupeState.mathX,
          centerY: loupeState.mathY,
          scale: viewport.scale * 2.4,
        };
        renderScene2D(lctx, lSize, lSize, zoomVp, objects, settings, {
          selectedIds,
          hoveredId,
        });
        // Precision crosshair inside loupe
        lctx.strokeStyle = 'rgba(239, 68, 68, 0.75)';
        lctx.lineWidth = 1;
        lctx.beginPath();
        lctx.moveTo(lSize / 2 - 12, lSize / 2);
        lctx.lineTo(lSize / 2 + 12, lSize / 2);
        lctx.moveTo(lSize / 2, lSize / 2 - 12);
        lctx.lineTo(lSize / 2, lSize / 2 + 12);
        lctx.stroke();
      }
    }
  }, [size, viewport, objects, settings, selectedIds, hoveredId, pending, loupeState]);

  const hitTestObjects = useCallback(
    (screenPt: Vec2, tolerancePx = 18): MathObject | null => {
      const mathPt = screenToMath(screenPt, viewport, size.w, size.h);
      const tolMath = tolerancePx / viewport.scale;

      // 1) Points first (highest priority)
      let bestPoint: PointObject | null = null;
      let bestPointDist = tolerancePx + 4;
      for (const o of objects) {
        if (!o.visible || o.kind !== 'point' || !Number.isFinite(o.x) || !Number.isFinite(o.y)) continue;
        const s = mathToScreen({ x: o.x, y: o.y }, viewport, size.w, size.h);
        const d = Math.hypot(s.x - screenPt.x, s.y - screenPt.y);
        if (d < bestPointDist) {
          bestPointDist = d;
          bestPoint = o;
        }
      }
      if (bestPoint) return bestPoint;

      // 2) Lines / Circles / Functions
      const scopeVars: Record<string, number> = {};
      for (const o of objects) if (o.kind === 'slider') scopeVars[o.name] = o.value;
      const scope = createBaseScope(scopeVars);

      for (const o of objects) {
        if (!o.visible) continue;
        if (o.kind === 'line' && !o.undefinedReason) {
          let dist = Infinity;
          if ((o.subKind === 'segment' || o.subKind === 'vector') && o.p1 && o.p2) {
            dist = distancePointToSegment(mathPt, o.p1, o.p2);
          } else if (o.subKind === 'ray' && o.p1 && o.p2) {
            dist = distancePointToRay(mathPt, o.p1, o.p2);
          } else {
            dist = distancePointToLineEquation(mathPt, o);
          }
          if (dist <= tolMath) return o;
        }
        if (o.kind === 'circle' && o.r > 0) {
          const dist = Math.abs(distance2D(mathPt, { x: o.cx, y: o.cy }) - o.r);
          if (dist <= tolMath) return o;
        }
        if (o.kind === 'function') {
          const fn = buildFunctionEvaluator(o, scope);
          const y = fn(mathPt.x);
          if (Number.isFinite(y) && Math.abs(y - mathPt.y) <= tolMath * 1.15) return o;
        }
      }

      // 3) Polygons (inside check)
      for (const o of objects) {
        if (!o.visible || o.kind !== 'polygon' || o.vertices.length < 3) continue;
        if (pointInPolygon(mathPt, o.vertices)) return o;
      }

      return null;
    },
    [objects, size, viewport],
  );

  const snapCoordinates = useCallback(
    (rawMath: Vec2, excludeId?: string): { pt: Vec2; snapLabel: string | null; onTarget?: { obj: MathObject; param: number } } => {
      if (settings.snapMode === 'off') return { pt: rawMath, snapLabel: null };

      const gridStep = niceGridStep(viewport.scale) / 5;
      const snapTol = 12 / viewport.scale;

      // 1) Origin snap
      if (Math.hypot(rawMath.x, rawMath.y) < snapTol) {
        return { pt: { x: 0, y: 0 }, snapLabel: '원점 (0, 0)' };
      }

      // 2) Axes snap
      if (Math.abs(rawMath.y) < snapTol * 0.8) {
        const snappedX = Math.round(rawMath.x / gridStep) * gridStep;
        if (Math.abs(rawMath.x - snappedX) < snapTol) {
          return { pt: { x: snappedX, y: 0 }, snapLabel: 'x축 스냅' };
        }
      }
      if (Math.abs(rawMath.x) < snapTol * 0.8) {
        const snappedY = Math.round(rawMath.y / gridStep) * gridStep;
        if (Math.abs(rawMath.y - snappedY) < snapTol) {
          return { pt: { x: 0, y: snappedY }, snapLabel: 'y축 스냅' };
        }
      }

      // 3) Magnetic snap to curves/circles/lines in auto mode when placing point
      if (settings.snapMode === 'auto' && activeTool === 'point') {
        const vars: Record<string, number> = {};
        for (const o of objects) if (o.kind === 'slider') vars[o.name] = o.value;
        const scope = createBaseScope(vars);

        for (const o of objects) {
          if (!o.visible || o.id === excludeId) continue;
          if (o.kind === 'circle' && o.r > 0) {
            const d = Math.abs(distance2D(rawMath, { x: o.cx, y: o.cy }) - o.r);
            if (d < snapTol) {
              const ang = Math.atan2(rawMath.y - o.cy, rawMath.x - o.cx);
              return {
                pt: { x: o.cx + o.r * Math.cos(ang), y: o.cy + o.r * Math.sin(ang) },
                snapLabel: `${o.name} 원 위`,
                onTarget: { obj: o, param: ang },
              };
            }
          }
          if (o.kind === 'function') {
            const fn = buildFunctionEvaluator(o, scope);
            const y = fn(rawMath.x);
            if (Number.isFinite(y) && Math.abs(y - rawMath.y) < snapTol) {
              return {
                pt: { x: rawMath.x, y },
                snapLabel: `${o.name} 곡선 위`,
                onTarget: { obj: o, param: rawMath.x },
              };
            }
          }
          if (o.kind === 'line' && !o.undefinedReason) {
            const dist = distancePointToLineEquation(rawMath, o);
            if (dist < snapTol) {
              const closest = closestPointOnLine(rawMath, o);
              return {
                pt: closest.pt,
                snapLabel: `${o.name} 위`,
                onTarget: { obj: o, param: closest.param },
              };
            }
          }
        }
      }

      // 4) Grid snap
      if (settings.snapMode === 'grid' || settings.snapMode === 'auto') {
        const step = settings.snapStep > 0 ? settings.snapStep : gridStep;
        const sx = Math.round(rawMath.x / step) * step;
        const sy = Math.round(rawMath.y / step) * step;
        const tol = settings.snapMode === 'grid' ? Infinity : snapTol * 0.7;
        if (Math.hypot(rawMath.x - sx, rawMath.y - sy) < tol) {
          return { pt: { x: sx, y: sy }, snapLabel: '격자 스냅' };
        }
      }

      return { pt: rawMath, snapLabel: null };
    },
    [activeTool, objects, settings.snapMode, settings.snapStep, viewport.scale],
  );

  // Pointer & Multi-Touch Gesture State
  const pointersRef = useRef(new Map<number, Vec2>());
  const gestureRef = useRef<{
    mode: 'none' | 'pan' | 'dragPoint' | 'pinch' | 'placeTool';
    startScreen: Vec2;
    startViewport: Viewport2D;
    dragPointId?: string;
    moved: boolean;
    pinchStartDist?: number;
    pinchStartVp?: Viewport2D;
    pinchCenterMath?: Vec2;
    latestObjects: MathObject[];
  }>({
    mode: 'none',
    startScreen: { x: 0, y: 0 },
    startViewport: viewport,
    moved: false,
    latestObjects: objects,
  });

  useEffect(() => {
    if (gestureRef.current.mode === 'none') {
      gestureRef.current.latestObjects = objects;
    }
  }, [objects]);

  const getLocalScreen = (e: React.PointerEvent): Vec2 => {
    const rect = canvasRef.current!.getBoundingClientRect();
    return { x: e.clientX - rect.left, y: e.clientY - rect.top };
  };

  const commitPointOrPick = (
    screenPt: Vec2,
    workingObjects: MathObject[],
    createIfMiss = true,
  ): { point: PointObject | null; objects: MathObject[]; createdNew: boolean } => {
    const hit = hitTestObjects(screenPt, 20);
    if (hit?.kind === 'point') {
      return { point: hit, objects: workingObjects, createdNew: false };
    }
    if (!createIfMiss) return { point: null, objects: workingObjects, createdNew: false };

    const rawMath = screenToMath(screenPt, viewport, size.w, size.h);
    const snapped = snapCoordinates(rawMath);
    const newPt: PointObject = {
      id: nextId('pt'),
      name: getNextObjectName(workingObjects, 'point'),
      rawInput: `(${formatNumber(snapped.pt.x, 2)}, ${formatNumber(snapped.pt.y, 2)})`,
      color: pickColor(workingObjects),
      visible: true,
      labelMode: 'name',
      lineWidth: 2,
      lineStyle: 'solid',
      opacity: 1,
      dependencies: snapped.onTarget ? [snapped.onTarget.obj.id] : [],
      kind: 'point',
      def: snapped.onTarget
        ? { type: 'onObject', targetId: snapped.onTarget.obj.id, param: snapped.onTarget.param }
        : { type: 'free' },
      x: snapped.pt.x,
      y: snapped.pt.y,
      size: settings.pointSize,
    };
    const next = recomputeAllObjects([...workingObjects, newPt], {
      angleUnit: settings.angleUnit,
      decimals: settings.decimalPlaces,
    });
    return { point: newPt, objects: next, createdNew: true };
  };

  const handleCanvasAction = (screenPt: Vec2) => {
    if (activeTool === 'delete') {
      const hit = hitTestObjects(screenPt, 22);
      if (hit) {
        const toRemove = collectDependents(hit.id, objects);
        const filtered = objects.filter((o) => !toRemove.has(o.id));
        onChangeObjects(recomputeAllObjects(filtered), true);
        onSelectIds(new Set());
      }
      return;
    }

    if (activeTool === 'move') {
      const hit = hitTestObjects(screenPt, 20);
      if (hit) onSelectIds(new Set([hit.id]));
      else onSelectIds(new Set());
      return;
    }

    if (activeTool === 'point') {
      const res = commitPointOrPick(screenPt, objects, true);
      if (res.createdNew) onChangeObjects(res.objects, true);
      else if (res.point) onSelectIds(new Set([res.point.id]));
      return;
    }

    if (activeTool === 'circleCenterRadius') {
      const res = commitPointOrPick(screenPt, objects, true);
      if (res.point) {
        if (res.createdNew) onChangeObjects(res.objects, true);
        onRequestRadiusPrompt?.(res.point);
      }
      return;
    }

    if (activeTool === 'area') {
      const hit = hitTestObjects(screenPt, 22);
      if (hit && (hit.kind === 'polygon' || hit.kind === 'circle')) {
        const meas: MathObject = {
          id: nextId('meas'),
          name: getNextObjectName(objects, 'other'),
          rawInput: `Area(${hit.name})`,
          color: hit.color,
          visible: true,
          labelMode: 'value',
          lineWidth: 2,
          lineStyle: 'solid',
          opacity: 1,
          dependencies: [hit.id],
          kind: 'measurement',
          measureKind: 'area',
          def: { type: 'area', targetId: hit.id },
          value: 0,
          text: '',
        };
        onChangeObjects(recomputeAllObjects([...objects, meas]), true);
      }
      return;
    }

    if (activeTool === 'intersect') {
      const hit = hitTestObjects(screenPt, 22);
      if (!hit || hit.kind === 'point') return;
      if (pending.objs.length === 0) {
        setPending({ points: [], objs: [hit] });
      } else if (pending.objs[0].id !== hit.id) {
        const o1 = pending.objs[0];
        const o2 = hit;
        const created: PointObject[] = [];
        for (let idx = 0; idx < 6; idx++) {
          const cand: PointObject = {
            id: nextId('pt'),
            name: getNextObjectName([...objects, ...created], 'point'),
            rawInput: `Intersect(${o1.name}, ${o2.name})`,
            color: '#64748b',
            visible: true,
            labelMode: 'name',
            lineWidth: 2,
            lineStyle: 'solid',
            opacity: 1,
            dependencies: [o1.id, o2.id],
            kind: 'point',
            def: { type: 'intersect', obj1Id: o1.id, obj2Id: o2.id, index: idx },
            x: 0,
            y: 0,
            size: settings.pointSize,
          };
          const evaled = recomputeAllObjects([...objects, cand]);
          const found = evaled[evaled.length - 1] as PointObject;
          if (Number.isFinite(found.x) && Number.isFinite(found.y)) created.push(found);
          else break;
        }
        if (created.length > 0) {
          onChangeObjects(recomputeAllObjects([...objects, ...created]), true);
        }
        setPending({ points: [], objs: [] });
      }
      return;
    }

    if (activeTool === 'perpendicular' || activeTool === 'parallel' || activeTool === 'reflectLine' || activeTool === 'tangent') {
      const hit = hitTestObjects(screenPt, 22);
      if (pending.points.length === 0 && pending.objs.length === 0) {
        const ptRes = commitPointOrPick(screenPt, objects, activeTool !== 'tangent');
        if (ptRes.point) {
          if (ptRes.createdNew) onChangeObjects(ptRes.objects, true);
          setPending({ points: [ptRes.point], objs: [] });
        }
      } else if (pending.points.length === 1) {
        const p = pending.points[0];
        if (!hit) return;
        if ((activeTool === 'perpendicular' || activeTool === 'parallel') && hit.kind === 'line') {
          const line: LineObject = {
            id: nextId('line'),
            name: getNextObjectName(objects, 'line'),
            rawInput: `${activeTool === 'perpendicular' ? 'PerpendicularLine' : 'ParallelLine'}(${p.name}, ${hit.name})`,
            color: pickColor(objects),
            visible: true,
            labelMode: 'name',
            lineWidth: settings.lineWidth,
            lineStyle: 'solid',
            opacity: 1,
            dependencies: [p.id, hit.id],
            kind: 'line',
            subKind: activeTool,
            def: { type: activeTool, pointId: p.id, targetId: hit.id },
            a: 0,
            b: 1,
            c: 0,
          };
          onChangeObjects(recomputeAllObjects([...objects, line]), true);
          setPending({ points: [], objs: [] });
        } else if (activeTool === 'reflectLine' && (hit.kind === 'line' || hit.kind === 'point')) {
          const refPt: PointObject = {
            id: nextId('pt'),
            name: `${p.name}'`,
            rawInput: `Reflect(${p.name}, ${hit.name})`,
            color: p.color,
            visible: true,
            labelMode: 'name',
            lineWidth: 2,
            lineStyle: 'solid',
            opacity: 1,
            dependencies: [p.id, hit.id],
            kind: 'point',
            def: { type: 'reflect', targetId: p.id, mirrorId: hit.id },
            x: 0,
            y: 0,
            size: settings.pointSize,
          };
          onChangeObjects(recomputeAllObjects([...objects, refPt]), true);
          setPending({ points: [], objs: [] });
        } else if (activeTool === 'tangent' && (hit.kind === 'function' || hit.kind === 'circle')) {
          const tan1: LineObject = {
            id: nextId('tan'),
            name: getNextObjectName(objects, 'line'),
            rawInput: `Tangent(${p.name}, ${hit.name})`,
            color: pickColor(objects),
            visible: true,
            labelMode: 'name',
            lineWidth: settings.lineWidth,
            lineStyle: 'solid',
            opacity: 1,
            dependencies: [p.id, hit.id],
            kind: 'line',
            subKind: 'tangent',
            def: { type: 'tangent', pointOrX: p.id, targetId: hit.id, index: 0 },
            a: 0,
            b: 1,
            c: 0,
          };
          const created: MathObject[] = [tan1];
          if (hit.kind === 'circle') {
            const tan2: LineObject = {
              ...tan1,
              id: nextId('tan'),
              name: getNextObjectName([...objects, tan1], 'line'),
              def: { type: 'tangent', pointOrX: p.id, targetId: hit.id, index: 1 },
            };
            created.push(tan2);
          }
          onChangeObjects(recomputeAllObjects([...objects, ...created]), true);
          setPending({ points: [], objs: [] });
        }
      }
      return;
    }

    // Tools taking points (Line, Segment, Ray, Vector, Midpoint, PerpBisector, Circle2, Circle3, Angle, Distance, Polygon, Rotate)
    if (activeTool === 'midpoint' || activeTool === 'distance' || activeTool === 'perpBisector') {
      const hit = hitTestObjects(screenPt, 20);
      if (pending.points.length === 0 && hit?.kind === 'line' && hit.subKind === 'segment' && hit.def.type === 'twoPoints') {
        const { aId, bId } = hit.def;
        if (activeTool === 'midpoint') {
          const mid: PointObject = {
            id: nextId('pt'),
            name: getNextObjectName(objects, 'point'),
            rawInput: `Midpoint(${hit.name})`,
            color: '#64748b',
            visible: true,
            labelMode: 'name',
            lineWidth: 2,
            lineStyle: 'solid',
            opacity: 1,
            dependencies: [aId, bId],
            kind: 'point',
            def: { type: 'midpoint', aId, bId },
            x: 0,
            y: 0,
            size: settings.pointSize,
          };
          onChangeObjects(recomputeAllObjects([...objects, mid]), true);
          return;
        }
        if (activeTool === 'distance') {
          const meas: MathObject = {
            id: nextId('meas'),
            name: getNextObjectName(objects, 'other'),
            rawInput: `Distance(${hit.name})`,
            color: hit.color,
            visible: true,
            labelMode: 'value',
            lineWidth: 2,
            lineStyle: 'solid',
            opacity: 1,
            dependencies: [aId, bId],
            kind: 'measurement',
            measureKind: 'distance',
            def: { type: 'distance', aId, bId },
            value: 0,
            text: '',
          };
          onChangeObjects(recomputeAllObjects([...objects, meas]), true);
          return;
        }
      }
    }

    const ptRes = commitPointOrPick(screenPt, objects, true);
    if (!ptRes.point) return;
    let workingObjs = ptRes.objects;
    if (ptRes.createdNew) onChangeObjects(workingObjs, false);

    // Polygon closing check
    if (activeTool === 'polygon') {
      if (pending.points.length >= 3 && ptRes.point.id === pending.points[0].id) {
        const poly: PolygonObject = {
          id: nextId('poly'),
          name: getNextObjectName(workingObjs, 'polygon'),
          rawInput: `Polygon(${pending.points.map((p) => p.name).join(', ')})`,
          color: pickColor(workingObjs),
          visible: true,
          labelMode: 'name',
          lineWidth: settings.lineWidth,
          lineStyle: 'solid',
          opacity: 0.2,
          dependencies: pending.points.map((p) => p.id),
          kind: 'polygon',
          vertexIds: pending.points.map((p) => p.id),
          vertices: [],
          area: 0,
          perimeter: 0,
        };
        onChangeObjects(recomputeAllObjects([...workingObjs, poly]), true);
        setPending({ points: [], objs: [] });
        return;
      }
      setPending({ points: [...pending.points, ptRes.point], objs: [] });
      return;
    }

    const nextPts = [...pending.points, ptRes.point];
    const needed =
      activeTool === 'circleThreePoints' || activeTool === 'angle' || activeTool === 'angleBisector' ? 3 : 2;

    if (nextPts.length < needed) {
      setPending({ points: nextPts, objs: [] });
      return;
    }

    // Complete 2-point or 3-point construction!
    let created: MathObject | null = null;
    if (activeTool === 'line' || activeTool === 'segment' || activeTool === 'ray' || activeTool === 'vector') {
      created = {
        id: nextId('line'),
        name: getNextObjectName(workingObjs, 'line'),
        rawInput: `${activeTool}(${nextPts[0].name}, ${nextPts[1].name})`,
        color: pickColor(workingObjs),
        visible: true,
        labelMode: 'name',
        lineWidth: settings.lineWidth,
        lineStyle: 'solid',
        opacity: 1,
        dependencies: [nextPts[0].id, nextPts[1].id],
        kind: 'line',
        subKind: activeTool,
        def: { type: 'twoPoints', aId: nextPts[0].id, bId: nextPts[1].id },
        a: 0,
        b: 1,
        c: 0,
      };
    } else if (activeTool === 'midpoint') {
      created = {
        id: nextId('pt'),
        name: getNextObjectName(workingObjs, 'point'),
        rawInput: `Midpoint(${nextPts[0].name}, ${nextPts[1].name})`,
        color: '#64748b',
        visible: true,
        labelMode: 'name',
        lineWidth: 2,
        lineStyle: 'solid',
        opacity: 1,
        dependencies: [nextPts[0].id, nextPts[1].id],
        kind: 'point',
        def: { type: 'midpoint', aId: nextPts[0].id, bId: nextPts[1].id },
        x: 0,
        y: 0,
        size: settings.pointSize,
      };
    } else if (activeTool === 'perpBisector') {
      created = {
        id: nextId('line'),
        name: getNextObjectName(workingObjs, 'line'),
        rawInput: `PerpendicularBisector(${nextPts[0].name}, ${nextPts[1].name})`,
        color: pickColor(workingObjs),
        visible: true,
        labelMode: 'name',
        lineWidth: settings.lineWidth,
        lineStyle: 'solid',
        opacity: 1,
        dependencies: [nextPts[0].id, nextPts[1].id],
        kind: 'line',
        subKind: 'perpBisector',
        def: { type: 'perpBisector', aId: nextPts[0].id, bId: nextPts[1].id },
        a: 0,
        b: 1,
        c: 0,
      };
    } else if (activeTool === 'circleCenterPoint') {
      created = {
        id: nextId('circ'),
        name: getNextObjectName(workingObjs, 'circle'),
        rawInput: `Circle(${nextPts[0].name}, ${nextPts[1].name})`,
        color: pickColor(workingObjs),
        visible: true,
        labelMode: 'name',
        lineWidth: settings.lineWidth,
        lineStyle: 'solid',
        opacity: 1,
        dependencies: [nextPts[0].id, nextPts[1].id],
        kind: 'circle',
        def: { type: 'centerPoint', centerId: nextPts[0].id, throughId: nextPts[1].id },
        cx: 0,
        cy: 0,
        r: 1,
      };
    } else if (activeTool === 'circleThreePoints') {
      created = {
        id: nextId('circ'),
        name: getNextObjectName(workingObjs, 'circle'),
        rawInput: `Circle(${nextPts.map((p) => p.name).join(', ')})`,
        color: pickColor(workingObjs),
        visible: true,
        labelMode: 'name',
        lineWidth: settings.lineWidth,
        lineStyle: 'solid',
        opacity: 1,
        dependencies: nextPts.map((p) => p.id),
        kind: 'circle',
        def: { type: 'threePoints', aId: nextPts[0].id, bId: nextPts[1].id, cId: nextPts[2].id },
        cx: 0,
        cy: 0,
        r: 1,
      };
    } else if (activeTool === 'angle') {
      created = {
        id: nextId('meas'),
        name: getNextObjectName(workingObjs, 'other'),
        rawInput: `Angle(${nextPts.map((p) => p.name).join(', ')})`,
        color: pickColor(workingObjs),
        visible: true,
        labelMode: 'value',
        lineWidth: 2,
        lineStyle: 'solid',
        opacity: 1,
        dependencies: nextPts.map((p) => p.id),
        kind: 'measurement',
        measureKind: 'angle',
        def: { type: 'angle', aId: nextPts[0].id, bId: nextPts[1].id, cId: nextPts[2].id },
        value: 0,
        text: '',
      };
    } else if (activeTool === 'angleBisector') {
      created = {
        id: nextId('line'),
        name: getNextObjectName(workingObjs, 'line'),
        rawInput: `AngleBisector(${nextPts.map((p) => p.name).join(', ')})`,
        color: pickColor(workingObjs),
        visible: true,
        labelMode: 'name',
        lineWidth: settings.lineWidth,
        lineStyle: 'dashed',
        opacity: 1,
        dependencies: nextPts.map((p) => p.id),
        kind: 'line',
        subKind: 'angleBisector',
        def: { type: 'angleBisector', aId: nextPts[0].id, bId: nextPts[1].id, cId: nextPts[2].id },
        a: 0,
        b: 1,
        c: 0,
      };
    } else if (activeTool === 'distance') {
      created = {
        id: nextId('meas'),
        name: getNextObjectName(workingObjs, 'other'),
        rawInput: `Distance(${nextPts[0].name}, ${nextPts[1].name})`,
        color: pickColor(workingObjs),
        visible: true,
        labelMode: 'value',
        lineWidth: 2,
        lineStyle: 'solid',
        opacity: 1,
        dependencies: [nextPts[0].id, nextPts[1].id],
        kind: 'measurement',
        measureKind: 'distance',
        def: { type: 'distance', aId: nextPts[0].id, bId: nextPts[1].id },
        value: 0,
        text: '',
      };
    } else if (activeTool === 'rotatePoint') {
      created = {
        id: nextId('pt'),
        name: `${nextPts[0].name}'`,
        rawInput: `Rotate(${nextPts[0].name}, 45°, ${nextPts[1].name})`,
        color: nextPts[0].color,
        visible: true,
        labelMode: 'name',
        lineWidth: 2,
        lineStyle: 'solid',
        opacity: 1,
        dependencies: [nextPts[0].id, nextPts[1].id],
        kind: 'point',
        def: { type: 'rotate', targetId: nextPts[0].id, centerId: nextPts[1].id, angleExpr: settings.angleUnit === 'deg' ? '45' : 'pi/4' },
        x: 0,
        y: 0,
        size: settings.pointSize,
      };
    } else if (activeTool === 'regularPolygon') {
      const a = nextPts[0];
      const b = nextPts[1];
      const n = 4;
      let ex = b.x - a.x;
      let ey = b.y - a.y;
      const stepAngle = (Math.PI * 2) / n;
      const cos = Math.cos(stepAngle);
      const sin = Math.sin(stepAngle);
      const extraPts: PointObject[] = [];
      let prev = b;
      for (let k = 2; k < n; k++) {
        const nextEx = ex * cos - ey * sin;
        const nextEy = ex * sin + ey * cos;
        ex = nextEx;
        ey = nextEy;
        const np: PointObject = {
          id: nextId('pt'),
          name: getNextObjectName([...workingObjs, ...extraPts], 'point'),
          rawInput: '',
          color: a.color,
          visible: true,
          labelMode: 'name',
          lineWidth: 2,
          lineStyle: 'solid',
          opacity: 1,
          dependencies: [],
          kind: 'point',
          def: { type: 'free' },
          x: prev.x + ex,
          y: prev.y + ey,
          size: settings.pointSize,
        };
        extraPts.push(np);
        prev = np;
      }
      const allV = [a, b, ...extraPts];
      workingObjs = [...workingObjs, ...extraPts];
      created = {
        id: nextId('poly'),
        name: getNextObjectName(workingObjs, 'polygon'),
        rawInput: `Polygon(${allV.map((p) => p.name).join(', ')})`,
        color: pickColor(workingObjs),
        visible: true,
        labelMode: 'name',
        lineWidth: settings.lineWidth,
        lineStyle: 'solid',
        opacity: 0.2,
        dependencies: allV.map((p) => p.id),
        kind: 'polygon',
        vertexIds: allV.map((p) => p.id),
        vertices: [],
        area: 0,
        perimeter: 0,
      };
    }

    if (created) {
      onChangeObjects(recomputeAllObjects([...workingObjs, created], { angleUnit: settings.angleUnit, decimals: settings.decimalPlaces }), true);
    }
    setPending({ points: [], objs: [] });
  };

  const onPointerDown = (e: React.PointerEvent) => {
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    const pt = getLocalScreen(e);
    pointersRef.current.set(e.pointerId, pt);

    // 2 fingers -> Pinch + Pan
    if (pointersRef.current.size === 2) {
      const [p1, p2] = Array.from(pointersRef.current.values());
      const center = { x: (p1.x + p2.x) * 0.5, y: (p1.y + p2.y) * 0.5 };
      gestureRef.current = {
        mode: 'pinch',
        startScreen: center,
        startViewport: viewport,
        moved: true,
        pinchStartDist: Math.hypot(p2.x - p1.x, p2.y - p1.y),
        pinchStartVp: viewport,
        pinchCenterMath: screenToMath(center, viewport, size.w, size.h),
        latestObjects: objects,
      };
      setLoupeState(null);
      return;
    }

    const hit = hitTestObjects(pt, 22);
    const isDraggablePoint =
      hit?.kind === 'point' &&
      !hit.fixed &&
      ((hit.def.type === 'free' && !hit.def.xExpr && !hit.def.yExpr) || hit.def.type === 'onObject');

    if (activeTool === 'move' && isDraggablePoint) {
      gestureRef.current = {
        mode: 'dragPoint',
        startScreen: pt,
        startViewport: viewport,
        dragPointId: hit.id,
        moved: false,
        latestObjects: objects,
      };
      onSelectIds(new Set([hit.id]));
      if (e.pointerType === 'touch' || settings.loupeEnabled) {
        setLoupeState({
          active: e.pointerType === 'touch',
          screenX: pt.x,
          screenY: pt.y,
          mathX: hit.x,
          mathY: hit.y,
          snapLabel: null,
        });
      }
      return;
    }

    if (activeTool === 'move') {
      gestureRef.current = {
        mode: 'pan',
        startScreen: pt,
        startViewport: viewport,
        moved: false,
        latestObjects: objects,
      };
    } else {
      gestureRef.current = {
        mode: 'placeTool',
        startScreen: pt,
        startViewport: viewport,
        moved: false,
        latestObjects: objects,
      };
      if (e.pointerType === 'touch') {
        const m = screenToMath(pt, viewport, size.w, size.h);
        const snap = snapCoordinates(m);
        setLoupeState({
          active: true,
          screenX: pt.x,
          screenY: pt.y,
          mathX: snap.pt.x,
          mathY: snap.pt.y,
          snapLabel: snap.snapLabel,
        });
      }
    }
  };

  const onPointerMove = (e: React.PointerEvent) => {
    const pt = getLocalScreen(e);
    if (pointersRef.current.has(e.pointerId)) {
      pointersRef.current.set(e.pointerId, pt);
    }

    const g = gestureRef.current;

    if (g.mode === 'pinch' && pointersRef.current.size >= 2 && g.pinchStartDist && g.pinchStartVp && g.pinchCenterMath) {
      const [p1, p2] = Array.from(pointersRef.current.values());
      const dist = Math.hypot(p2.x - p1.x, p2.y - p1.y);
      const center = { x: (p1.x + p2.x) * 0.5, y: (p1.y + p2.y) * 0.5 };
      const ratio = dist / Math.max(10, g.pinchStartDist);
      const newScale = Math.max(8, Math.min(800, g.pinchStartVp.scale * ratio));
      // Keep pinchCenterMath under current screen center
      const newCenterX = g.pinchCenterMath.x - (center.x - size.w * 0.5) / newScale;
      const newCenterY = g.pinchCenterMath.y + (center.y - size.h * 0.5) / newScale;
      onChangeViewport({ centerX: newCenterX, centerY: newCenterY, scale: newScale });
      return;
    }

    if (g.mode === 'pan') {
      const dx = pt.x - g.startScreen.x;
      const dy = pt.y - g.startScreen.y;
      if (Math.hypot(dx, dy) > 4) g.moved = true;
      onChangeViewport({
        centerX: g.startViewport.centerX - dx / g.startViewport.scale,
        centerY: g.startViewport.centerY + dy / g.startViewport.scale,
        scale: g.startViewport.scale,
      });
      return;
    }

    if (g.mode === 'dragPoint' && g.dragPointId) {
      if (Math.hypot(pt.x - g.startScreen.x, pt.y - g.startScreen.y) > 3) g.moved = true;
      const offsetPt =
        e.pointerType === 'touch' && settings.loupeEnabled
          ? { x: pt.x, y: pt.y - settings.loupeOffsetPx * 0.25 }
          : pt;
      const rawMath = screenToMath(offsetPt, viewport, size.w, size.h);
      const snapped = snapCoordinates(rawMath, g.dragPointId);

      const updated = g.latestObjects.map((o) => {
        if (o.id !== g.dragPointId || o.kind !== 'point') return o;
        if (o.def.type === 'free') {
          return {
            ...o,
            def: { type: 'free' as const },
            x: snapped.pt.x,
            y: snapped.pt.y,
            rawInput: `(${formatNumber(snapped.pt.x, 2)}, ${formatNumber(snapped.pt.y, 2)})`,
          };
        }
        if (o.def.type === 'onObject') {
          const targetId = o.def.targetId;
          const target = g.latestObjects.find((t) => t.id === targetId);
          let param = o.def.param;
          if (target?.kind === 'function') param = rawMath.x;
          else if (target?.kind === 'circle') param = Math.atan2(rawMath.y - target.cy, rawMath.x - target.cx);
          else if (target?.kind === 'line') param = closestPointOnLine(rawMath, target).param;
          return { ...o, def: { ...o.def, param } };
        }
        return o;
      });
      const recomputed = recomputeAllObjects(updated, {
        angleUnit: settings.angleUnit,
        decimals: settings.decimalPlaces,
      });
      g.latestObjects = recomputed;
      onChangeObjects(recomputed, false);

      const dragged = recomputed.find((o) => o.id === g.dragPointId) as PointObject | undefined;
      if (dragged) {
        setLoupeState({
          active: e.pointerType === 'touch' || settings.loupeEnabled,
          screenX: pt.x,
          screenY: pt.y,
          mathX: dragged.x,
          mathY: dragged.y,
          snapLabel: snapped.snapLabel,
        });
      }
      return;
    }

    if (g.mode === 'placeTool') {
      const m = screenToMath(pt, viewport, size.w, size.h);
      const snap = snapCoordinates(m);
      setLoupeState({
        active: e.pointerType === 'touch',
        screenX: pt.x,
        screenY: pt.y,
        mathX: snap.pt.x,
        mathY: snap.pt.y,
        snapLabel: snap.snapLabel,
      });
      return;
    }

    // Hover feedback for mouse
    if (e.pointerType === 'mouse') {
      const hit = hitTestObjects(pt, 14);
      setHoveredId(hit?.id ?? null);
      if (pending.points.length > 0) {
        const m = screenToMath(pt, viewport, size.w, size.h);
        setLoupeState({
          active: false,
          screenX: pt.x,
          screenY: pt.y,
          mathX: m.x,
          mathY: m.y,
          snapLabel: null,
        });
      } else if (loupeState) {
        setLoupeState(null);
      }
    }
  };

  const onPointerUp = (e: React.PointerEvent) => {
    const pt = getLocalScreen(e);
    pointersRef.current.delete(e.pointerId);
    const g = gestureRef.current;

    if (g.mode === 'dragPoint') {
      if (g.moved) onChangeObjects(g.latestObjects, true);
    } else if (g.mode === 'pan' && !g.moved) {
      handleCanvasAction(pt);
    } else if (g.mode === 'placeTool') {
      handleCanvasAction(pt);
    }

    if (pointersRef.current.size === 0) {
      gestureRef.current.mode = 'none';
      setLoupeState(null);
    }
  };

  const onWheel = (e: React.WheelEvent) => {
    e.preventDefault();
    const rect = canvasRef.current!.getBoundingClientRect();
    const sx = e.clientX - rect.left;
    const sy = e.clientY - rect.top;
    const before = screenToMath({ x: sx, y: sy }, viewport, size.w, size.h);
    const factor = e.deltaY < 0 ? 1.12 : 1 / 1.12;
    const newScale = Math.max(8, Math.min(800, viewport.scale * factor));
    onChangeViewport({
      centerX: before.x - (sx - size.w * 0.5) / newScale,
      centerY: before.y + (sy - size.h * 0.5) / newScale,
      scale: newScale,
    });
  };

  return (
    <div ref={containerRef} className="canvas2d-container">
      <canvas
        ref={canvasRef}
        className="canvas2d-surface"
        style={{
          cursor: activeTool === 'move' ? (hoveredId ? 'grab' : 'default') : 'crosshair',
        }}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
        onWheel={onWheel}
      />

      {/* Active Tool Guidance Pill */}
      {(activeTool !== 'move' || pending.points.length > 0 || pending.objs.length > 0) && (
        <div className="tool-hint-pill" role="status">
          <span>{TOOL_HINTS[activeTool]}</span>
          {(pending.points.length > 0 || pending.objs.length > 0) && (
            <button
              type="button"
              className="hint-cancel-btn"
              onClick={() => setPending({ points: [], objs: [] })}
            >
              취소
            </button>
          )}
        </div>
      )}

      {/* Precision Finger-Offset Magnifier Loupe */}
      {loupeState?.active && settings.loupeEnabled && (
        <div
          className="precision-loupe"
          style={{
            left: Math.max(60, Math.min(size.w - 60, loupeState.screenX)),
            top: Math.max(70, loupeState.screenY - settings.loupeOffsetPx),
          }}
        >
          <canvas ref={loupeCanvasRef} className="loupe-canvas" />
          <div className="loupe-coords mono">
            ({formatNumber(loupeState.mathX, 2)}, {formatNumber(loupeState.mathY, 2)})
            {loupeState.snapLabel && <span className="loupe-snap"> · {loupeState.snapLabel}</span>}
          </div>
        </div>
      )}
    </div>
  );
};

function pointInPolygon(pt: Vec2, vs: Vec2[]): boolean {
  let inside = false;
  for (let i = 0, j = vs.length - 1; i < vs.length; j = i++) {
    const xi = vs[i].x, yi = vs[i].y;
    const xj = vs[j].x, yj = vs[j].y;
    const intersect = yi > pt.y !== yj > pt.y && pt.x < ((xj - xi) * (pt.y - yi)) / (yj - yi + 1e-12) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

function collectDependents(rootId: string, objects: MathObject[]): Set<string> {
  const remove = new Set<string>([rootId]);
  let added = true;
  while (added) {
    added = false;
    for (const o of objects) {
      if (!remove.has(o.id) && o.dependencies.some((d) => remove.has(d))) {
        remove.add(o.id);
        added = true;
      }
    }
  }
  return remove;
}

import type {
  AppSettings,
  MathObject,
  PointObject,
  Vec2,
  Viewport2D,
} from '../types/math';
import {
  createBaseScope,
  formatNumber,
  make2VarEvaluator,
  makeScalarEvaluator,
} from './expression';
import { buildFunctionEvaluator } from './evaluator';

export function mathToScreen(pt: Vec2, vp: Viewport2D, w: number, h: number): Vec2 {
  return {
    x: w * 0.5 + (pt.x - vp.centerX) * vp.scale,
    y: h * 0.5 - (pt.y - vp.centerY) * vp.scale,
  };
}

export function screenToMath(pt: Vec2, vp: Viewport2D, w: number, h: number): Vec2 {
  return {
    x: vp.centerX + (pt.x - w * 0.5) / vp.scale,
    y: vp.centerY - (pt.y - h * 0.5) / vp.scale,
  };
}

export function niceGridStep(scale: number, targetPx = 82): number {
  const raw = targetPx / scale;
  const exp = Math.floor(Math.log10(raw));
  const base = 10 ** exp;
  const frac = raw / base;
  if (frac <= 1.5) return 1 * base;
  if (frac <= 3.5) return 2 * base;
  if (frac <= 7.5) return 5 * base;
  return 10 * base;
}

interface ThemeColors {
  canvas: string;
  axis: string;
  major: string;
  minor: string;
  label: string;
  text: string;
  accent: string;
}

function getThemeColors(canvasEl: HTMLCanvasElement): ThemeColors {
  const style = getComputedStyle(document.documentElement);
  const read = (v: string, fallback: string) => style.getPropertyValue(v).trim() || fallback;
  void canvasEl;
  return {
    canvas: read('--bg-canvas', '#ffffff'),
    axis: read('--grid-axis', '#334155'),
    major: read('--grid-major', '#cbd5e1'),
    minor: read('--grid-minor', '#f1f5f9'),
    label: read('--grid-label', '#475569'),
    text: read('--text-primary', '#0f172a'),
    accent: read('--accent', '#2563eb'),
  };
}

function buildRuntimeScope(objects: MathObject[]) {
  const vars: Record<string, number> = {};
  const fns: Record<string, (x: number) => number> = {};

  for (const o of objects) {
    if (o.kind === 'slider') vars[o.name] = o.value;
    if (o.kind === 'point' && Number.isFinite(o.x) && Number.isFinite(o.y)) {
      vars[`x_${o.name}`] = o.x;
      vars[`y_${o.name}`] = o.y;
    }
  }
  const scope1 = createBaseScope(vars, fns);
  for (const o of objects) {
    if (o.kind === 'function') {
      fns[o.name] = buildFunctionEvaluator(o, scope1);
    }
  }
  return { scope: createBaseScope(vars, fns), fns, vars };
}

function setStrokeDash(ctx: CanvasRenderingContext2D, style: 'solid' | 'dashed' | 'dotted', width: number) {
  if (style === 'dashed') ctx.setLineDash([width * 3.5, width * 2.5]);
  else if (style === 'dotted') ctx.setLineDash([width, width * 2.2]);
  else ctx.setLineDash([]);
}

export interface Render2DExtra {
  selectedIds: Set<string>;
  hoveredId: string | null;
  pendingPoints?: Vec2[];
  previewCursor?: Vec2 | null;
  snapLabel?: string | null;
}

export function renderScene2D(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  vp: Viewport2D,
  objects: MathObject[],
  settings: AppSettings,
  extra: Render2DExtra,
) {
  const colors = getThemeColors(ctx.canvas);
  ctx.save();
  ctx.fillStyle = colors.canvas;
  ctx.fillRect(0, 0, w, h);

  const topLeft = screenToMath({ x: 0, y: 0 }, vp, w, h);
  const botRight = screenToMath({ x: w, y: h }, vp, w, h);
  const xMin = topLeft.x;
  const xMax = botRight.x;
  const yMin = botRight.y;
  const yMax = topLeft.y;
  const majorStep = niceGridStep(vp.scale);

  // 1. Grid
  if (settings.gridMode === 'polar') {
    drawPolarGrid(ctx, w, h, vp, majorStep, colors);
  } else if (settings.gridMode !== 'none') {
    drawCartesianGrid(ctx, w, h, vp, xMin, xMax, yMin, yMax, majorStep, settings.gridMode === 'majorMinor', colors);
  }

  // 2. Axes & Ticks
  if (settings.showAxes) {
    drawAxes(ctx, w, h, vp, xMin, xMax, yMin, yMax, majorStep, colors);
  }

  const { scope, fns } = buildRuntimeScope(objects);

  // 3. Polygons & Integrals & Inequalities (bottom layer)
  for (const obj of objects) {
    if (!obj.visible) continue;

    if (obj.kind === 'polygon' && obj.vertices.length >= 3) {
      ctx.save();
      ctx.beginPath();
      obj.vertices.forEach((v, idx) => {
        const s = mathToScreen(v, vp, w, h);
        if (idx === 0) ctx.moveTo(s.x, s.y);
        else ctx.lineTo(s.x, s.y);
      });
      ctx.closePath();
      ctx.fillStyle = obj.color;
      ctx.globalAlpha = obj.opacity || 0.2;
      ctx.fill();
      ctx.globalAlpha = 1;
      ctx.strokeStyle = obj.color;
      ctx.lineWidth = obj.lineWidth;
      setStrokeDash(ctx, obj.lineStyle, obj.lineWidth);
      ctx.stroke();
      ctx.restore();
    }

    if (obj.kind === 'integral' && Number.isFinite(obj.aVal) && Number.isFinite(obj.bVal)) {
      const target = objects.find((o) => o.id === obj.targetId);
      if (target?.kind === 'function') {
        const fn = fns[target.name] || buildFunctionEvaluator(target, scope);
        const lo = Math.min(obj.aVal, obj.bVal);
        const hi = Math.max(obj.aVal, obj.bVal);
        const steps = 160;
        const axisY = mathToScreen({ x: 0, y: 0 }, vp, w, h).y;
        ctx.save();
        ctx.beginPath();
        const s0 = mathToScreen({ x: lo, y: 0 }, vp, w, h);
        ctx.moveTo(s0.x, axisY);
        for (let i = 0; i <= steps; i++) {
          const x = lo + ((hi - lo) * i) / steps;
          const y = fn(x);
          if (Number.isFinite(y)) {
            const p = mathToScreen({ x, y }, vp, w, h);
            ctx.lineTo(p.x, p.y);
          }
        }
        const sEnd = mathToScreen({ x: hi, y: 0 }, vp, w, h);
        ctx.lineTo(sEnd.x, axisY);
        ctx.closePath();
        ctx.fillStyle = obj.color;
        ctx.globalAlpha = obj.opacity || 0.28;
        ctx.fill();
        ctx.globalAlpha = 0.9;
        ctx.strokeStyle = obj.color;
        ctx.lineWidth = 1.5;
        ctx.stroke();
        ctx.restore();
      }
    }

    if (obj.kind === 'implicit') {
      drawImplicitObject(ctx, w, h, vp, obj.lhsExpr, obj.rhsExpr, obj.relation, obj.color, obj.lineWidth, obj.opacity, scope);
    }
  }

  // 4. Curves (functions, parametric, polar) & Lines & Circles
  for (const obj of objects) {
    if (!obj.visible) continue;
    const isSelected = extra.selectedIds.has(obj.id);
    const isHovered = extra.hoveredId === obj.id;
    const strokeW = obj.lineWidth + (isSelected ? 1.8 : isHovered ? 1 : 0);

    if (obj.kind === 'function') {
      const fn = fns[obj.name] || buildFunctionEvaluator(obj, scope);
      drawFunctionCurve(ctx, w, h, vp, fn, obj.color, strokeW, obj.lineStyle, obj.domainMin, obj.domainMax);
      if (obj.labelMode !== 'hidden') {
        const labelX = Math.max(xMin + (xMax - xMin) * 0.12, Math.min(xMax - (xMax - xMin) * 0.12, 1.2));
        const labelY = fn(labelX);
        if (Number.isFinite(labelY) && labelY > yMin && labelY < yMax) {
          const s = mathToScreen({ x: labelX, y: labelY }, vp, w, h);
          drawBadgeLabel(ctx, obj.name, s.x + 8, s.y - 10, obj.color, colors.canvas);
        }
      }
    }

    if (obj.kind === 'parametric') {
      const fx = makeScalarEvaluator(obj.xExpr, obj.param || 't', scope);
      const fy = makeScalarEvaluator(obj.yExpr, obj.param || 't', scope);
      drawParametricCurve(ctx, w, h, vp, fx, fy, obj.tMin, obj.tMax, obj.color, strokeW, obj.lineStyle);
    }

    if (obj.kind === 'polar') {
      const fr = makeScalarEvaluator(obj.rExpr, 'theta', scope);
      drawParametricCurve(
        ctx,
        w,
        h,
        vp,
        (th) => fr(th) * Math.cos(th),
        (th) => fr(th) * Math.sin(th),
        obj.thetaMin,
        obj.thetaMax,
        obj.color,
        strokeW,
        obj.lineStyle,
      );
    }

    if (obj.kind === 'line' && !obj.undefinedReason) {
      drawLineObject(ctx, w, h, vp, obj, strokeW);
    }

    if (obj.kind === 'circle' && Number.isFinite(obj.cx) && Number.isFinite(obj.cy) && obj.r > 0) {
      const c = mathToScreen({ x: obj.cx, y: obj.cy }, vp, w, h);
      const rPx = obj.r * vp.scale;
      ctx.save();
      if (isSelected) {
        ctx.strokeStyle = obj.color;
        ctx.globalAlpha = 0.25;
        ctx.lineWidth = strokeW + 6;
        ctx.beginPath();
        ctx.arc(c.x, c.y, rPx, 0, Math.PI * 2);
        ctx.stroke();
      }
      ctx.globalAlpha = 1;
      ctx.strokeStyle = obj.color;
      ctx.lineWidth = strokeW;
      setStrokeDash(ctx, obj.lineStyle, strokeW);
      ctx.beginPath();
      ctx.arc(c.x, c.y, rPx, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }

    if (obj.kind === 'pointList') {
      ctx.save();
      if (obj.connected && obj.points.length > 1) {
        ctx.strokeStyle = obj.color;
        ctx.lineWidth = 2;
        ctx.beginPath();
        obj.points.forEach((pt, idx) => {
          const s = mathToScreen(pt, vp, w, h);
          if (idx === 0) ctx.moveTo(s.x, s.y);
          else ctx.lineTo(s.x, s.y);
        });
        ctx.stroke();
      }
      ctx.fillStyle = obj.color;
      for (const pt of obj.points) {
        const s = mathToScreen(pt, vp, w, h);
        ctx.beginPath();
        ctx.arc(s.x, s.y, 4.5, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = colors.canvas;
        ctx.lineWidth = 1.5;
        ctx.stroke();
      }
      ctx.restore();
    }

    if (obj.kind === 'measurement' && !obj.undefinedReason && obj.anchor) {
      const s = mathToScreen(obj.anchor, vp, w, h);
      if (obj.measureKind === 'angle' && obj.angleStart !== undefined && obj.angleSweep !== undefined) {
        ctx.save();
        ctx.fillStyle = obj.color;
        ctx.globalAlpha = 0.2;
        ctx.beginPath();
        ctx.moveTo(s.x, s.y);
        ctx.arc(s.x, s.y, 26, -obj.angleStart - obj.angleSweep, -obj.angleStart);
        ctx.closePath();
        ctx.fill();
        ctx.globalAlpha = 1;
        ctx.strokeStyle = obj.color;
        ctx.lineWidth = 1.8;
        ctx.beginPath();
        ctx.arc(s.x, s.y, 26, -obj.angleStart - obj.angleSweep, -obj.angleStart);
        ctx.stroke();
        ctx.restore();
      }
      drawBadgeLabel(ctx, obj.text, s.x + 12, s.y - 12, obj.color, colors.canvas);
    }
  }

  // 5. Point traces
  for (const obj of objects) {
    if (!obj.visible || obj.kind !== 'point' || !obj.showTrace || !obj.traceHistory?.length) continue;
    ctx.save();
    ctx.fillStyle = obj.color;
    ctx.globalAlpha = 0.45;
    for (const pt of obj.traceHistory) {
      const s = mathToScreen(pt, vp, w, h);
      ctx.beginPath();
      ctx.arc(s.x, s.y, 2.5, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  // 6. Construction Rubber-Band Preview
  if (extra.pendingPoints && extra.pendingPoints.length > 0 && extra.previewCursor) {
    ctx.save();
    ctx.strokeStyle = colors.accent;
    ctx.lineWidth = 2;
    ctx.setLineDash([6, 4]);
    const pts = [...extra.pendingPoints, extra.previewCursor].map((p) => mathToScreen(p, vp, w, h));
    ctx.beginPath();
    pts.forEach((p, idx) => {
      if (idx === 0) ctx.moveTo(p.x, p.y);
      else ctx.lineTo(p.x, p.y);
    });
    ctx.stroke();
    ctx.restore();
  }

  // 7. Points (top layer for crisp touch legibility)
  for (const obj of objects) {
    if (!obj.visible || obj.kind !== 'point' || !Number.isFinite(obj.x) || !Number.isFinite(obj.y)) continue;
    drawPointObject(ctx, w, h, vp, obj, settings, colors, extra.selectedIds.has(obj.id), extra.hoveredId === obj.id);
  }

  ctx.restore();
}

function drawCartesianGrid(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  vp: Viewport2D,
  xMin: number,
  xMax: number,
  yMin: number,
  yMax: number,
  majorStep: number,
  showMinor: boolean,
  colors: ThemeColors,
) {
  if (showMinor) {
    const minorStep = majorStep / 5;
    ctx.strokeStyle = colors.minor;
    ctx.lineWidth = 1;
    ctx.beginPath();
    const startX = Math.floor(xMin / minorStep) * minorStep;
    for (let x = startX; x <= xMax; x += minorStep) {
      const sx = mathToScreen({ x, y: 0 }, vp, w, h).x;
      ctx.moveTo(sx, 0);
      ctx.lineTo(sx, h);
    }
    const startY = Math.floor(yMin / minorStep) * minorStep;
    for (let y = startY; y <= yMax; y += minorStep) {
      const sy = mathToScreen({ x: 0, y }, vp, w, h).y;
      ctx.moveTo(0, sy);
      ctx.lineTo(w, sy);
    }
    ctx.stroke();
  }

  ctx.strokeStyle = colors.major;
  ctx.lineWidth = 1;
  ctx.beginPath();
  const startX = Math.floor(xMin / majorStep) * majorStep;
  for (let x = startX; x <= xMax; x += majorStep) {
    const sx = mathToScreen({ x, y: 0 }, vp, w, h).x;
    ctx.moveTo(sx, 0);
    ctx.lineTo(sx, h);
  }
  const startY = Math.floor(yMin / majorStep) * majorStep;
  for (let y = startY; y <= yMax; y += majorStep) {
    const sy = mathToScreen({ x: 0, y }, vp, w, h).y;
    ctx.moveTo(0, sy);
    ctx.lineTo(w, sy);
  }
  ctx.stroke();
}

function drawPolarGrid(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  vp: Viewport2D,
  majorStep: number,
  colors: ThemeColors,
) {
  const origin = mathToScreen({ x: 0, y: 0 }, vp, w, h);
  const corners = [
    Math.hypot(origin.x, origin.y),
    Math.hypot(w - origin.x, origin.y),
    Math.hypot(origin.x, h - origin.y),
    Math.hypot(w - origin.x, h - origin.y),
  ];
  const maxR = Math.max(...corners) / vp.scale;

  ctx.strokeStyle = colors.major;
  ctx.lineWidth = 1;
  for (let r = majorStep; r <= maxR; r += majorStep) {
    ctx.beginPath();
    ctx.arc(origin.x, origin.y, r * vp.scale, 0, Math.PI * 2);
    ctx.stroke();
  }

  ctx.strokeStyle = colors.minor;
  const maxLine = Math.max(...corners);
  for (let deg = 0; deg < 180; deg += 30) {
    const rad = (deg * Math.PI) / 180;
    ctx.beginPath();
    ctx.moveTo(origin.x - Math.cos(rad) * maxLine, origin.y + Math.sin(rad) * maxLine);
    ctx.lineTo(origin.x + Math.cos(rad) * maxLine, origin.y - Math.sin(rad) * maxLine);
    ctx.stroke();
  }
}

function drawAxes(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  vp: Viewport2D,
  xMin: number,
  xMax: number,
  yMin: number,
  yMax: number,
  majorStep: number,
  colors: ThemeColors,
) {
  const origin = mathToScreen({ x: 0, y: 0 }, vp, w, h);
  ctx.strokeStyle = colors.axis;
  ctx.lineWidth = 1.6;

  // X Axis
  if (origin.y >= 0 && origin.y <= h) {
    ctx.beginPath();
    ctx.moveTo(0, origin.y);
    ctx.lineTo(w, origin.y);
    ctx.stroke();
  }
  // Y Axis
  if (origin.x >= 0 && origin.x <= w) {
    ctx.beginPath();
    ctx.moveTo(origin.x, 0);
    ctx.lineTo(origin.x, h);
    ctx.stroke();
  }

  ctx.font = '11px var(--font-mono, monospace)';
  ctx.fillStyle = colors.label;

  const labelY = Math.max(14, Math.min(h - 14, origin.y + 14));
  const startX = Math.floor(xMin / majorStep) * majorStep;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'top';
  for (let x = startX; x <= xMax; x += majorStep) {
    if (Math.abs(x) < majorStep * 0.05) continue;
    const sx = mathToScreen({ x, y: 0 }, vp, w, h).x;
    if (sx < 18 || sx > w - 18) continue;
    ctx.fillText(formatAxisNumber(x), sx, labelY);
  }

  const labelX = Math.max(26, Math.min(w - 10, origin.x - 6));
  ctx.textAlign = origin.x < 26 ? 'left' : 'right';
  ctx.textBaseline = 'middle';
  const startY = Math.floor(yMin / majorStep) * majorStep;
  for (let y = startY; y <= yMax; y += majorStep) {
    if (Math.abs(y) < majorStep * 0.05) continue;
    const sy = mathToScreen({ x: 0, y }, vp, w, h).y;
    if (sy < 14 || sy > h - 14) continue;
    ctx.fillText(formatAxisNumber(y), labelX, sy);
  }

  if (origin.x >= 14 && origin.x <= w - 8 && origin.y >= 8 && origin.y <= h - 16) {
    ctx.textAlign = 'right';
    ctx.textBaseline = 'top';
    ctx.fillText('0', origin.x - 5, origin.y + 4);
  }
}

function formatAxisNumber(n: number): string {
  const rounded = Number(n.toPrecision(6));
  return Object.is(rounded, -0) ? '0' : String(rounded);
}

function drawFunctionCurve(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  vp: Viewport2D,
  fn: (x: number) => number,
  color: string,
  lineWidth: number,
  lineStyle: 'solid' | 'dashed' | 'dotted',
  domainMin?: number,
  domainMax?: number,
) {
  ctx.save();
  ctx.strokeStyle = color;
  ctx.lineWidth = lineWidth;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  setStrokeDash(ctx, lineStyle, lineWidth);

  const pxStep = 2;
  let drawing = false;
  let prevSy = 0;

  ctx.beginPath();
  for (let px = -2; px <= w + 2; px += pxStep) {
    const x = screenToMath({ x: px, y: 0 }, vp, w, h).x;
    if ((domainMin !== undefined && x < domainMin) || (domainMax !== undefined && x > domainMax)) {
      drawing = false;
      continue;
    }
    const y = fn(x);
    if (!Number.isFinite(y)) {
      drawing = false;
      continue;
    }
    const sy = mathToScreen({ x, y }, vp, w, h).y;
    // Guard against vertical asymptote spikes
    if (drawing && Math.abs(sy - prevSy) > h * 1.15 && (sy < -h || sy > 2 * h || prevSy < -h || prevSy > 2 * h)) {
      drawing = false;
    }
    if (!drawing) {
      ctx.moveTo(px, sy);
      drawing = true;
    } else {
      ctx.lineTo(px, sy);
    }
    prevSy = sy;
  }
  ctx.stroke();
  ctx.restore();
}

function drawParametricCurve(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  vp: Viewport2D,
  fx: (t: number) => number,
  fy: (t: number) => number,
  tMin: number,
  tMax: number,
  color: string,
  lineWidth: number,
  lineStyle: 'solid' | 'dashed' | 'dotted',
) {
  ctx.save();
  ctx.strokeStyle = color;
  ctx.lineWidth = lineWidth;
  setStrokeDash(ctx, lineStyle, lineWidth);
  const steps = 360;
  let drawing = false;
  ctx.beginPath();
  for (let i = 0; i <= steps; i++) {
    const t = tMin + ((tMax - tMin) * i) / steps;
    const x = fx(t);
    const y = fy(t);
    if (!Number.isFinite(x) || !Number.isFinite(y)) {
      drawing = false;
      continue;
    }
    const s = mathToScreen({ x, y }, vp, w, h);
    if (!drawing) {
      ctx.moveTo(s.x, s.y);
      drawing = true;
    } else {
      ctx.lineTo(s.x, s.y);
    }
  }
  ctx.stroke();
  ctx.restore();
}

function drawImplicitObject(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  vp: Viewport2D,
  lhsExpr: string,
  rhsExpr: string,
  relation: string,
  color: string,
  lineWidth: number,
  opacity: number,
  scope: Record<string, unknown>,
) {
  const f = make2VarEvaluator(`(${lhsExpr}) - (${rhsExpr})`, 'x', 'y', scope);
  const cell = Math.max(8, Math.round(Math.min(w, h) / 68));
  const cols = Math.ceil(w / cell);
  const rows = Math.ceil(h / cell);
  const grid = new Float64Array((cols + 1) * (rows + 1));

  for (let r = 0; r <= rows; r++) {
    const sy = r * cell;
    for (let c = 0; c <= cols; c++) {
      const sx = c * cell;
      const m = screenToMath({ x: sx, y: sy }, vp, w, h);
      grid[r * (cols + 1) + c] = f(m.x, m.y);
    }
  }

  // Inequality fill
  if (relation !== '=') {
    ctx.save();
    ctx.fillStyle = color;
    ctx.globalAlpha = opacity || 0.2;
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const val = grid[r * (cols + 1) + c];
        if (!Number.isFinite(val)) continue;
        const ok =
          relation === '<' || relation === '<=' ? val <= 0 : val >= 0;
        if (ok) {
          ctx.fillRect(c * cell, r * cell, cell, cell);
        }
      }
    }
    ctx.restore();
  }

  // Marching squares contour for F(x, y) = 0
  ctx.save();
  ctx.strokeStyle = color;
  ctx.lineWidth = lineWidth;
  if (relation === '<' || relation === '>') ctx.setLineDash([6, 4]);
  ctx.beginPath();
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const idx = r * (cols + 1) + c;
      const v00 = grid[idx];
      const v10 = grid[idx + 1];
      const v11 = grid[idx + cols + 2];
      const v01 = grid[idx + cols + 1];
      if (!Number.isFinite(v00) || !Number.isFinite(v10) || !Number.isFinite(v11) || !Number.isFinite(v01)) continue;
      // Avoid bogus contour across discontinuities
      if (Math.max(Math.abs(v00), Math.abs(v10), Math.abs(v11), Math.abs(v01)) > 5e4) continue;

      const x0 = c * cell;
      const y0 = r * cell;
      const pts: Vec2[] = [];
      const interp = (a: number, b: number) => a / (a - b);

      if ((v00 > 0) !== (v10 > 0)) pts.push({ x: x0 + interp(v00, v10) * cell, y: y0 });
      if ((v10 > 0) !== (v11 > 0)) pts.push({ x: x0 + cell, y: y0 + interp(v10, v11) * cell });
      if ((v11 > 0) !== (v01 > 0)) pts.push({ x: x0 + (1 - interp(v11, v01)) * cell, y: y0 + cell });
      if ((v01 > 0) !== (v00 > 0)) pts.push({ x: x0, y: y0 + (1 - interp(v01, v00)) * cell });

      if (pts.length >= 2) {
        ctx.moveTo(pts[0].x, pts[0].y);
        ctx.lineTo(pts[1].x, pts[1].y);
        if (pts.length === 4) {
          ctx.moveTo(pts[2].x, pts[2].y);
          ctx.lineTo(pts[3].x, pts[3].y);
        }
      }
    }
  }
  ctx.stroke();
  ctx.restore();
}

function drawLineObject(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  vp: Viewport2D,
  obj: Extract<MathObject, { kind: 'line' }>,
  lineWidth: number,
) {
  ctx.save();
  ctx.strokeStyle = obj.color;
  ctx.fillStyle = obj.color;
  ctx.lineWidth = lineWidth;
  setStrokeDash(ctx, obj.lineStyle, lineWidth);

  if ((obj.subKind === 'segment' || obj.subKind === 'vector') && obj.p1 && obj.p2) {
    const s1 = mathToScreen(obj.p1, vp, w, h);
    const s2 = mathToScreen(obj.p2, vp, w, h);
    ctx.beginPath();
    ctx.moveTo(s1.x, s1.y);
    ctx.lineTo(s2.x, s2.y);
    ctx.stroke();

    if (obj.subKind === 'vector') {
      const ang = Math.atan2(s2.y - s1.y, s2.x - s1.x);
      const headLen = 11 + lineWidth;
      ctx.setLineDash([]);
      ctx.beginPath();
      ctx.moveTo(s2.x, s2.y);
      ctx.lineTo(s2.x - headLen * Math.cos(ang - Math.PI / 6), s2.y - headLen * Math.sin(ang - Math.PI / 6));
      ctx.lineTo(s2.x - headLen * Math.cos(ang + Math.PI / 6), s2.y - headLen * Math.sin(ang + Math.PI / 6));
      ctx.closePath();
      ctx.fill();
    }
    ctx.restore();
    return;
  }

  if (obj.subKind === 'ray' && obj.p1 && obj.p2) {
    const s1 = mathToScreen(obj.p1, vp, w, h);
    const s2 = mathToScreen(obj.p2, vp, w, h);
    const dx = s2.x - s1.x;
    const dy = s2.y - s1.y;
    const len = Math.hypot(dx, dy);
    if (len > 1e-6) {
      const big = Math.max(w, h) * 2;
      ctx.beginPath();
      ctx.moveTo(s1.x, s1.y);
      ctx.lineTo(s1.x + (dx / len) * big, s1.y + (dy / len) * big);
      ctx.stroke();
    }
    ctx.restore();
    return;
  }

  // Infinite line ax + by + c = 0
  const tl = screenToMath({ x: 0, y: 0 }, vp, w, h);
  const br = screenToMath({ x: w, y: h }, vp, w, h);
  let m1: Vec2;
  let m2: Vec2;
  if (Math.abs(obj.b) > Math.abs(obj.a)) {
    m1 = { x: tl.x - 1, y: -(obj.a * (tl.x - 1) + obj.c) / obj.b };
    m2 = { x: br.x + 1, y: -(obj.a * (br.x + 1) + obj.c) / obj.b };
  } else {
    m1 = { x: -(obj.b * (br.y - 1) + obj.c) / obj.a, y: br.y - 1 };
    m2 = { x: -(obj.b * (tl.y + 1) + obj.c) / obj.a, y: tl.y + 1 };
  }
  const s1 = mathToScreen(m1, vp, w, h);
  const s2 = mathToScreen(m2, vp, w, h);
  ctx.beginPath();
  ctx.moveTo(s1.x, s1.y);
  ctx.lineTo(s2.x, s2.y);
  ctx.stroke();
  ctx.restore();
}

function drawPointObject(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  vp: Viewport2D,
  obj: PointObject,
  settings: AppSettings,
  colors: ThemeColors,
  isSelected: boolean,
  isHovered: boolean,
) {
  const s = mathToScreen({ x: obj.x, y: obj.y }, vp, w, h);
  if (s.x < -30 || s.x > w + 30 || s.y < -30 || s.y > h + 30) return;
  const r = (obj.size || settings.pointSize) + (isSelected ? 2 : isHovered ? 1 : 0);

  ctx.save();
  if (isSelected || isHovered) {
    ctx.beginPath();
    ctx.arc(s.x, s.y, r + 6, 0, Math.PI * 2);
    ctx.fillStyle = obj.color;
    ctx.globalAlpha = 0.22;
    ctx.fill();
    ctx.globalAlpha = 1;
  }

  ctx.beginPath();
  ctx.arc(s.x, s.y, r, 0, Math.PI * 2);
  ctx.fillStyle = obj.def.type === 'free' || obj.def.type === 'onObject' ? obj.color : '#64748b';
  ctx.fill();
  ctx.lineWidth = 2;
  ctx.strokeStyle = colors.canvas;
  ctx.stroke();

  if (obj.labelMode !== 'hidden') {
    const label =
      obj.labelMode === 'value'
        ? `(${formatNumber(obj.x, settings.decimalPlaces)}, ${formatNumber(obj.y, settings.decimalPlaces)})`
        : obj.labelMode === 'nameValue'
          ? `${obj.name} (${formatNumber(obj.x, settings.decimalPlaces)}, ${formatNumber(obj.y, settings.decimalPlaces)})`
          : obj.name;
    drawBadgeLabel(ctx, label, s.x + r + 5, s.y - r - 4, obj.color, colors.canvas);
  }
  ctx.restore();
}

function drawBadgeLabel(
  ctx: CanvasRenderingContext2D,
  text: string,
  x: number,
  y: number,
  color: string,
  bgColor: string,
) {
  ctx.save();
  ctx.font = '600 12px var(--font-sans, sans-serif)';
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'left';
  ctx.lineWidth = 3.5;
  ctx.strokeStyle = bgColor;
  ctx.strokeText(text, x, y);
  ctx.fillStyle = color;
  ctx.fillText(text, x, y);
  ctx.restore();
}

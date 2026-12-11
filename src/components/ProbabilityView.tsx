import React, { useMemo, useState } from 'react';
import {
  computeProbability,
  distDensity,
  distDomain,
  DISTRIBUTIONS,
  inverseCDF,
} from '../engine/probability';
import { formatNumber } from '../engine/expression';
import { DistributionType, ProbabilityState, TailMode } from '../types/math';

interface ProbabilityViewProps {
  state: ProbabilityState;
  onChange: (next: ProbabilityState) => void;
}

export const ProbabilityView: React.FC<ProbabilityViewProps> = ({ state, onChange }) => {
  const [targetProbInput, setTargetProbInput] = useState('0.95');
  const meta = DISTRIBUTIONS[state.distribution];
  const domain = useMemo(
    () => distDomain(state.distribution, state.params),
    [state.distribution, state.params],
  );
  const probability = useMemo(() => computeProbability(state), [state]);

  const switchDist = (dist: DistributionType) => {
    const nextMeta = DISTRIBUTIONS[dist];
    const nextParams: Record<string, number> = {};
    for (const f of nextMeta.paramFields) nextParams[f.key] = f.defaultVal;
    const dom = distDomain(dist, nextParams);
    onChange({
      distribution: dist,
      params: nextParams,
      tailMode: state.tailMode,
      lower: Number((dom.mean - (Number.isFinite(dom.sd) ? dom.sd : 1)).toFixed(2)),
      upper: Number((dom.mean + (Number.isFinite(dom.sd) ? dom.sd : 1)).toFixed(2)),
    });
  };

  const handleQuantileApply = () => {
    const p = Number(targetProbInput);
    if (!Number.isFinite(p) || p <= 0 || p >= 1) return;
    if (state.tailMode === 'left') {
      const q = inverseCDF(state.distribution, state.params, p);
      onChange({ ...state, upper: Number(q.toFixed(4)) });
    } else if (state.tailMode === 'right') {
      const q = inverseCDF(state.distribution, state.params, 1 - p);
      onChange({ ...state, lower: Number(q.toFixed(4)) });
    } else if (state.tailMode === 'interval') {
      const lo = inverseCDF(state.distribution, state.params, (1 - p) / 2);
      const hi = inverseCDF(state.distribution, state.params, 1 - (1 - p) / 2);
      onChange({ ...state, lower: Number(lo.toFixed(4)), upper: Number(hi.toFixed(4)) });
    } else {
      const lo = inverseCDF(state.distribution, state.params, p / 2);
      const hi = inverseCDF(state.distribution, state.params, 1 - p / 2);
      onChange({ ...state, lower: Number(lo.toFixed(4)), upper: Number(hi.toFixed(4)) });
    }
  };

  // Build SVG plot
  const W = 460;
  const H = 220;
  const padL = 32;
  const padR = 16;
  const padT = 18;
  const padB = 30;
  const plotW = W - padL - padR;
  const plotH = H - padT - padB;

  const { samples, maxY } = useMemo(() => {
    const pts: Array<{ x: number; y: number }> = [];
    let mx = 0.01;
    if (meta.discrete) {
      const start = Math.max(0, Math.floor(domain.xMin));
      const end = Math.ceil(domain.xMax);
      for (let k = start; k <= end; k++) {
        const y = distDensity(state.distribution, state.params, k);
        mx = Math.max(mx, y);
        pts.push({ x: k, y });
      }
    } else {
      const n = 180;
      for (let i = 0; i <= n; i++) {
        const x = domain.xMin + ((domain.xMax - domain.xMin) * i) / n;
        const y = distDensity(state.distribution, state.params, x);
        if (Number.isFinite(y)) {
          mx = Math.max(mx, y);
          pts.push({ x, y });
        }
      }
    }
    return { samples: pts, maxY: mx * 1.12 };
  }, [domain.xMax, domain.xMin, meta.discrete, state.distribution, state.params]);

  const toSvgX = (x: number) =>
    padL + ((x - domain.xMin) / Math.max(1e-6, domain.xMax - domain.xMin)) * plotW;
  const toSvgY = (y: number) => padT + plotH - (y / maxY) * plotH;

  const isInShaded = (x: number) => {
    const lo = Math.min(state.lower, state.upper);
    const hi = Math.max(state.lower, state.upper);
    if (state.tailMode === 'left') return x <= state.upper;
    if (state.tailMode === 'right') return x >= state.lower;
    if (state.tailMode === 'interval') return x >= lo && x <= hi;
    return x <= lo || x >= hi;
  };

  const curvePath = useMemo(() => {
    if (meta.discrete || samples.length === 0) return '';
    return samples
      .map((p, i) => `${i === 0 ? 'M' : 'L'} ${toSvgX(p.x).toFixed(1)} ${toSvgY(p.y).toFixed(1)}`)
      .join(' ');
  }, [meta.discrete, samples]);

  const shadedPaths = useMemo(() => {
    if (meta.discrete) return [];
    const segs: string[] = [];
    let current: Array<{ x: number; y: number }> = [];
    for (const p of samples) {
      if (isInShaded(p.x)) {
        current.push(p);
      } else if (current.length > 0) {
        segs.push(buildAreaPath(current));
        current = [];
      }
    }
    if (current.length > 0) segs.push(buildAreaPath(current));
    return segs;

    function buildAreaPath(pts: Array<{ x: number; y: number }>): string {
      const base = padT + plotH;
      const firstX = toSvgX(pts[0].x).toFixed(1);
      const lastX = toSvgX(pts[pts.length - 1].x).toFixed(1);
      const top = pts
        .map((p) => `L ${toSvgX(p.x).toFixed(1)} ${toSvgY(p.y).toFixed(1)}`)
        .join(' ');
      return `M ${firstX} ${base} ${top} L ${lastX} ${base} Z`;
    }
  }, [meta.discrete, samples, state.lower, state.upper, state.tailMode]);

  return (
    <div className="prob-view">
      {/* Distribution selector & stats */}
      <div className="prob-header-grid">
        <label className="field-group">
          <span className="field-label">분포 선택</span>
          <select
            className="ui-select"
            value={state.distribution}
            onChange={(e) => switchDist(e.target.value as DistributionType)}
          >
            {(Object.keys(DISTRIBUTIONS) as DistributionType[]).map((k) => (
              <option key={k} value={k}>
                {DISTRIBUTIONS[k].label}
              </option>
            ))}
          </select>
        </label>

        <div className="prob-stats-pill mono">
          <span>μ = {formatNumber(domain.mean, 3)}</span>
          <span>σ = {Number.isFinite(domain.sd) ? formatNumber(domain.sd, 3) : '∞'}</span>
        </div>
      </div>

      {/* Parameters */}
      <div className="prob-params-row">
        {meta.paramFields.map((f) => (
          <label key={f.key} className="field-group compact">
            <span className="field-label">{f.label}</span>
            <input
              type="number"
              className="ui-input mono"
              value={state.params[f.key] ?? f.defaultVal}
              min={f.min}
              max={f.max}
              step={f.step}
              onChange={(e) => {
                const v = Number(e.target.value);
                if (Number.isFinite(v)) {
                  onChange({ ...state, params: { ...state.params, [f.key]: v } });
                }
              }}
            />
          </label>
        ))}
      </div>

      {/* Chart */}
      <div className="prob-chart-card">
        <svg viewBox={`0 0 ${W} ${H}`} className="prob-svg">
          {/* Baseline */}
          <line x1={padL} y1={padT + plotH} x2={W - padR} y2={padT + plotH} stroke="var(--border-strong)" strokeWidth="1.5" />

          {meta.discrete ? (
            samples.map((p) => {
              const barW = Math.max(4, Math.min(20, (plotW / Math.max(1, samples.length)) * 0.72));
              const sx = toSvgX(p.x) - barW / 2;
              const sy = toSvgY(p.y);
              const bh = padT + plotH - sy;
              const active = isInShaded(p.x);
              return (
                <rect
                  key={p.x}
                  x={sx}
                  y={sy}
                  width={barW}
                  height={Math.max(1, bh)}
                  rx={2}
                  fill={active ? 'var(--accent)' : 'var(--border-strong)'}
                  opacity={active ? 0.85 : 0.45}
                />
              );
            })
          ) : (
            <>
              {shadedPaths.map((d, idx) => (
                <path key={idx} d={d} fill="var(--accent)" opacity="0.28" />
              ))}
              <path d={curvePath} fill="none" stroke="var(--accent)" strokeWidth="2.5" />
            </>
          )}

          {/* Axis Labels */}
          {[0, 0.25, 0.5, 0.75, 1].map((t) => {
            const xVal = domain.xMin + (domain.xMax - domain.xMin) * t;
            const sx = toSvgX(xVal);
            return (
              <g key={t}>
                <line x1={sx} y1={padT + plotH} x2={sx} y2={padT + plotH + 4} stroke="var(--text-muted)" />
                <text x={sx} y={H - 8} textAnchor="middle" fontSize="10" fill="var(--text-muted)">
                  {formatNumber(xVal, 1)}
                </text>
              </g>
            );
          })}
        </svg>
      </div>

      {/* Tail Mode Controls */}
      <div className="tail-mode-bar">
        {(
          [
            { id: 'left', label: '좌측 P(X≤b)' },
            { id: 'interval', label: '구간 P(a≤X≤b)' },
            { id: 'right', label: '우측 P(X≥a)' },
            { id: 'twoTailed', label: '양측 검정' },
          ] as Array<{ id: TailMode; label: string }>
        ).map((m) => (
          <button
            key={m.id}
            type="button"
            className={`seg-btn ${state.tailMode === m.id ? 'active' : ''}`}
            onClick={() => onChange({ ...state, tailMode: m.id })}
          >
            {m.label}
          </button>
        ))}
      </div>

      {/* Bounds & Readout */}
      <div className="prob-bounds-row">
        {state.tailMode !== 'left' && (
          <label className="field-group compact">
            <span className="field-label">하한 a</span>
            <input
              type="number"
              step={meta.discrete ? 1 : 0.1}
              className="ui-input mono"
              value={state.lower}
              onChange={(e) => onChange({ ...state, lower: Number(e.target.value) })}
            />
          </label>
        )}
        {state.tailMode !== 'right' && (
          <label className="field-group compact">
            <span className="field-label">상한 b</span>
            <input
              type="number"
              step={meta.discrete ? 1 : 0.1}
              className="ui-input mono"
              value={state.upper}
              onChange={(e) => onChange({ ...state, upper: Number(e.target.value) })}
            />
          </label>
        )}
        <div className="prob-result-box">
          <span className="prob-result-label">확률 P</span>
          <span className="prob-result-val mono">{formatNumber(probability, 5)}</span>
        </div>
      </div>

      {/* Inverse Quantile */}
      <div className="prob-inverse-row">
        <span className="field-label">역함수(분위수) 찾기: P =</span>
        <input
          type="number"
          step="0.01"
          min="0.001"
          max="0.999"
          className="ui-input mono"
          style={{ width: 92 }}
          value={targetProbInput}
          onChange={(e) => setTargetProbInput(e.target.value)}
        />
        <button type="button" className="secondary-pill-btn" onClick={handleQuantileApply}>
          경계값 계산
        </button>
      </div>
    </div>
  );
};

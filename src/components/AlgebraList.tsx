import React, { useState } from 'react';
import {
  ChevronDown,
  ChevronUp,
  Eye,
  EyeOff,
  Pause,
  Play,
  Sliders,
  Trash2,
} from 'lucide-react';
import { AppSettings, MathObject, SliderObject } from '../types/math';
import { formatNumber } from '../engine/expression';
import { OBJECT_PALETTE } from '../engine/commandParser';
import { MathDisplay } from './MathDisplay';

interface AlgebraListProps {
  objects: MathObject[];
  settings: AppSettings;
  selectedIds: Set<string>;
  onSelect: (id: string) => void;
  onToggleVisible: (id: string) => void;
  onUpdateObject: (id: string, patch: Partial<MathObject>) => void;
  onDeleteObject: (id: string) => void;
  onRunQuickCommand: (cmd: string) => void;
  onEditRaw?: (obj: MathObject) => void;
}

export const AlgebraList: React.FC<AlgebraListProps> = ({
  objects,
  settings,
  selectedIds,
  onSelect,
  onToggleVisible,
  onUpdateObject,
  onDeleteObject,
  onRunQuickCommand,
  onEditRaw,
}) => {
  const [expandedStyleId, setExpandedStyleId] = useState<string | null>(null);

  if (objects.length === 0) {
    return (
      <div className="empty-state-box">
        <p className="empty-title">아직 도형이나 식이 없습니다</p>
        <p className="empty-sub">
          아래 입력창에 <code>y = x^2 - 2</code>, <code>A = (2, 3)</code>,{' '}
          <code>Circle(A, 3)</code> 등을 입력하거나 툴바로 캔버스를 터치해 보세요.
        </p>
      </div>
    );
  }

  return (
    <div className="algebra-list">
      {objects.map((obj) => {
        const isSel = selectedIds.has(obj.id);
        const isExpanded = expandedStyleId === obj.id;
        return (
          <div
            key={obj.id}
            className={`algebra-card ${isSel ? 'selected' : ''} ${!obj.visible ? 'hidden-obj' : ''}`}
            onClick={() => onSelect(obj.id)}
          >
            <div className="algebra-card-main">
              {/* Visibility Dot */}
              <button
                type="button"
                className="vis-dot-btn"
                aria-label={obj.visible ? '숨기기' : '보이기'}
                onClick={(e) => {
                  e.stopPropagation();
                  onToggleVisible(obj.id);
                }}
              >
                <span
                  className="vis-dot"
                  style={{
                    backgroundColor: obj.visible ? obj.color : 'transparent',
                    borderColor: obj.color,
                  }}
                />
              </button>

              {/* Expression & Readout */}
              <div className="algebra-info">
                <div className="algebra-title-row">
                  <span className="obj-name">{obj.name}</span>
                  <span className="obj-kind-badge">{kindLabel(obj)}</span>
                </div>
                <div
                  className="algebra-expr"
                  onDoubleClick={(e) => {
                    e.stopPropagation();
                    onEditRaw?.(obj);
                  }}
                >
                  {renderObjectValue(obj, settings)}
                </div>
                {obj.undefinedReason && (
                  <div className="algebra-warn">{obj.undefinedReason}</div>
                )}
              </div>

              {/* Actions */}
              <div className="algebra-actions" onClick={(e) => e.stopPropagation()}>
                <button
                  type="button"
                  className="icon-btn-sm"
                  onClick={() => onToggleVisible(obj.id)}
                  title={obj.visible ? '숨기기' : '보이기'}
                >
                  {obj.visible ? <Eye size={15} /> : <EyeOff size={15} />}
                </button>
                <button
                  type="button"
                  className="icon-btn-sm"
                  onClick={() => setExpandedStyleId(isExpanded ? null : obj.id)}
                  title="스타일 및 빠른 도구"
                >
                  {isExpanded ? <ChevronUp size={15} /> : <ChevronDown size={15} />}
                </button>
                <button
                  type="button"
                  className="icon-btn-sm danger"
                  onClick={() => onDeleteObject(obj.id)}
                  title="삭제"
                >
                  <Trash2 size={15} />
                </button>
              </div>
            </div>

            {/* Interactive Slider Control */}
            {obj.kind === 'slider' && (
              <SliderControl
                slider={obj}
                onChange={(patch) => onUpdateObject(obj.id, patch)}
              />
            )}

            {/* Quick Function Chips + Style Editor */}
            {isExpanded && (
              <div className="algebra-drawer" onClick={(e) => e.stopPropagation()}>
                {obj.kind === 'function' && (
                  <div className="quick-fn-chips">
                    <button
                      type="button"
                      className="mini-action-btn"
                      onClick={() => onRunQuickCommand(`Derivative(${obj.name})`)}
                    >
                      도함수 {obj.name}'
                    </button>
                    <button
                      type="button"
                      className="mini-action-btn"
                      onClick={() => onRunQuickCommand(`Roots(${obj.name})`)}
                    >
                      실근
                    </button>
                    <button
                      type="button"
                      className="mini-action-btn"
                      onClick={() => onRunQuickCommand(`Extremum(${obj.name})`)}
                    >
                      극값
                    </button>
                    <button
                      type="button"
                      className="mini-action-btn"
                      onClick={() => onRunQuickCommand(`Integral(${obj.name}, -2, 2)`)}
                    >
                      정적분 [-2,2]
                    </button>
                  </div>
                )}

                {obj.kind === 'point' && (
                  <div className="quick-fn-chips">
                    <button
                      type="button"
                      className={`mini-action-btn ${obj.showTrace ? 'active' : ''}`}
                      onClick={() =>
                        onUpdateObject(obj.id, { showTrace: !obj.showTrace, traceHistory: [] })
                      }
                    >
                      자취 {obj.showTrace ? '켜짐' : '켜기'}
                    </button>
                    <button
                      type="button"
                      className="mini-action-btn"
                      onClick={() =>
                        onUpdateObject(obj.id, {
                          labelMode:
                            obj.labelMode === 'name'
                              ? 'nameValue'
                              : obj.labelMode === 'nameValue'
                                ? 'hidden'
                                : 'name',
                        })
                      }
                    >
                      라벨: {obj.labelMode}
                    </button>
                  </div>
                )}

                {/* Color & Stroke Picker */}
                <div className="style-row">
                  <div className="color-swatches">
                    {OBJECT_PALETTE.map((c) => (
                      <button
                        key={c}
                        type="button"
                        className={`color-swatch ${obj.color === c ? 'active' : ''}`}
                        style={{ backgroundColor: c }}
                        onClick={() => onUpdateObject(obj.id, { color: c })}
                        aria-label={`색상 ${c}`}
                      />
                    ))}
                  </div>

                  {obj.kind !== 'slider' && obj.kind !== 'point' && (
                    <div className="line-style-pills">
                      {(['solid', 'dashed', 'dotted'] as const).map((st) => (
                        <button
                          key={st}
                          type="button"
                          className={`seg-btn ${obj.lineStyle === st ? 'active' : ''}`}
                          onClick={() => onUpdateObject(obj.id, { lineStyle: st })}
                        >
                          {st === 'solid' ? '실선' : st === 'dashed' ? '파선' : '점선'}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
};

const SliderControl: React.FC<{
  slider: SliderObject;
  onChange: (patch: Partial<SliderObject>) => void;
}> = ({ slider, onChange }) => {
  const [showRange, setShowRange] = useState(false);

  return (
    <div className="slider-box" onClick={(e) => e.stopPropagation()}>
      <div className="slider-top-row">
        <button
          type="button"
          className="slider-play-btn"
          onClick={() => onChange({ playing: !slider.playing })}
          aria-label={slider.playing ? '일시정지' : '재생'}
        >
          {slider.playing ? <Pause size={14} /> : <Play size={14} />}
        </button>
        <input
          type="range"
          className="slider-range"
          min={slider.min}
          max={slider.max}
          step={slider.step}
          value={slider.value}
          onChange={(e) => onChange({ value: Number(e.target.value) })}
        />
        <span className="slider-val mono">{formatNumber(slider.value, 2)}</span>
        <button
          type="button"
          className="icon-btn-sm"
          onClick={() => setShowRange(!showRange)}
          title="슬라이더 범위 설정"
        >
          <Sliders size={13} />
        </button>
      </div>

      {showRange && (
        <div className="slider-range-config">
          <label>
            최소
            <input
              type="number"
              className="ui-input mono"
              value={slider.min}
              onChange={(e) => onChange({ min: Number(e.target.value) })}
            />
          </label>
          <label>
            최대
            <input
              type="number"
              className="ui-input mono"
              value={slider.max}
              onChange={(e) => onChange({ max: Number(e.target.value) })}
            />
          </label>
          <label>
            간격
            <input
              type="number"
              className="ui-input mono"
              step="0.05"
              value={slider.step}
              onChange={(e) => onChange({ step: Math.max(0.01, Number(e.target.value)) })}
            />
          </label>
        </div>
      )}
    </div>
  );
};

function kindLabel(obj: MathObject): string {
  switch (obj.kind) {
    case 'slider':
      return '슬라이더';
    case 'point':
      return '점';
    case 'function':
      return obj.derivativeOfId ? '도함수' : '함수';
    case 'parametric':
      return '매개변수';
    case 'polar':
      return '극좌표';
    case 'implicit':
      return obj.relation === '=' ? '음함수' : '부등식';
    case 'line':
      return obj.subKind === 'segment'
        ? '선분'
        : obj.subKind === 'vector'
          ? '벡터'
          : obj.subKind === 'ray'
            ? '반직선'
            : obj.subKind === 'tangent'
              ? '접선'
              : '직선';
    case 'circle':
      return '원';
    case 'polygon':
      return '다각형';
    case 'integral':
      return '정적분';
    case 'measurement':
      return obj.measureKind === 'angle' ? '각도' : obj.measureKind === 'area' ? '넓이' : '측정';
    case 'pointList':
      return '점 목록';
    case 'object3d':
      return `3D ${obj.subKind}`;
  }
}

function renderObjectValue(obj: MathObject, settings: AppSettings): React.ReactNode {
  const dec = settings.decimalPlaces;
  switch (obj.kind) {
    case 'slider':
      return <span className="mono">{obj.name} = {formatNumber(obj.value, dec)}</span>;
    case 'point':
      return (
        <span className="mono">
          ({formatNumber(obj.x, dec)}, {formatNumber(obj.y, dec)})
        </span>
      );
    case 'function':
      return obj.latex ? (
        <MathDisplay latex={`${obj.name}(${obj.variable}) = ${obj.latex}`} />
      ) : (
        <span className="mono">{obj.name}({obj.variable}) = {obj.expr}</span>
      );
    case 'line':
      if (obj.subKind === 'segment' && obj.length !== undefined) {
        return <span className="mono">{obj.rawInput} · 길이 {formatNumber(obj.length, dec)}</span>;
      }
      return <span className="mono">{obj.rawInput}</span>;
    case 'circle':
      return (
        <span className="mono">
          중심 ({formatNumber(obj.cx, dec)}, {formatNumber(obj.cy, dec)}), r = {formatNumber(obj.r, dec)}
        </span>
      );
    case 'polygon':
      return (
        <span className="mono">
          넓이 = {formatNumber(obj.area, dec)} · 둘레 = {formatNumber(obj.perimeter, dec)}
        </span>
      );
    case 'integral':
      return (
        <span className="mono">
          ∫[{formatNumber(obj.aVal, 2)}, {formatNumber(obj.bVal, 2)}] = {formatNumber(obj.areaValue, 4)}
        </span>
      );
    case 'measurement':
      return <span className="mono">{obj.text}</span>;
    case 'pointList':
      return <span className="mono">점 {obj.points.length}개</span>;
    default:
      return obj.latex ? <MathDisplay latex={obj.latex} /> : <span className="mono">{obj.rawInput}</span>;
  }
}

import React from 'react';
import {
  Circle,
  Compass,
  Crosshair,
  Eraser,
  GitBranch,
  Hexagon,
  Maximize2,
  Minus,
  MousePointer2,
  MoveRight,
  Pentagon,
  Ruler,
  Shapes,
  Slash,
  SlidersHorizontal,
  Spline,
  Star,
  Triangle,
  X,
} from 'lucide-react';
import { ToolId } from '../types/math';

export interface ToolDef {
  id: ToolId;
  label: string;
  category: '기본' | '점' | '선·벡터' | '작도' | '원·다각형' | '측정·변환';
  icon: React.ReactNode;
}

export const ALL_TOOLS: ToolDef[] = [
  { id: 'move', label: '이동', category: '기본', icon: <MousePointer2 size={18} /> },
  { id: 'point', label: '점', category: '점', icon: <Crosshair size={18} /> },
  { id: 'intersect', label: '교점', category: '점', icon: <GitBranch size={18} /> },
  { id: 'midpoint', label: '중점', category: '점', icon: <Maximize2 size={18} /> },
  { id: 'line', label: '직선', category: '선·벡터', icon: <Slash size={18} /> },
  { id: 'segment', label: '선분', category: '선·벡터', icon: <Minus size={18} /> },
  { id: 'ray', label: '반직선', category: '선·벡터', icon: <MoveRight size={18} /> },
  { id: 'vector', label: '벡터', category: '선·벡터', icon: <MoveRight size={18} /> },
  { id: 'perpendicular', label: '수선', category: '작도', icon: <Shapes size={18} /> },
  { id: 'parallel', label: '평행선', category: '작도', icon: <Shapes size={18} /> },
  { id: 'perpBisector', label: '수직이등분선', category: '작도', icon: <Shapes size={18} /> },
  { id: 'angleBisector', label: '각이등분선', category: '작도', icon: <Triangle size={18} /> },
  { id: 'tangent', label: '접선', category: '작도', icon: <Spline size={18} /> },
  { id: 'circleCenterPoint', label: '원(중심+점)', category: '원·다각형', icon: <Circle size={18} /> },
  { id: 'circleCenterRadius', label: '원(반지름)', category: '원·다각형', icon: <Compass size={18} /> },
  { id: 'circleThreePoints', label: '세점 원', category: '원·다각형', icon: <Circle size={18} /> },
  { id: 'polygon', label: '다각형', category: '원·다각형', icon: <Pentagon size={18} /> },
  { id: 'regularPolygon', label: '정사각형', category: '원·다각형', icon: <Hexagon size={18} /> },
  { id: 'angle', label: '각도', category: '측정·변환', icon: <Triangle size={18} /> },
  { id: 'distance', label: '거리', category: '측정·변환', icon: <Ruler size={18} /> },
  { id: 'area', label: '넓이', category: '측정·변환', icon: <Pentagon size={18} /> },
  { id: 'reflectLine', label: '선대칭', category: '측정·변환', icon: <Shapes size={18} /> },
  { id: 'rotatePoint', label: '회전', category: '측정·변환', icon: <Compass size={18} /> },
  { id: 'slider', label: '슬라이더', category: '기본', icon: <SlidersHorizontal size={18} /> },
  { id: 'delete', label: '삭제', category: '기본', icon: <Eraser size={18} /> },
];

interface ToolPaletteProps {
  activeTool: ToolId;
  pinnedTools: ToolId[];
  onSelectTool: (id: ToolId) => void;
  onTogglePin: (id: ToolId) => void;
  onClose?: () => void;
}

const CATEGORIES: Array<ToolDef['category']> = [
  '기본',
  '점',
  '선·벡터',
  '작도',
  '원·다각형',
  '측정·변환',
];

export const ToolPalette: React.FC<ToolPaletteProps> = ({
  activeTool,
  pinnedTools,
  onSelectTool,
  onTogglePin,
  onClose,
}) => {
  return (
    <div className="tool-palette">
      <div className="tool-palette-head">
        <div>
          <h3>기하 작도 도구</h3>
          <p>별(★)을 눌러 한 손 엄지 툴바에 즐겨찾기 고정할 수 있습니다.</p>
        </div>
        {onClose && (
          <button type="button" className="icon-btn-sm" onClick={onClose} aria-label="닫기">
            <X size={18} />
          </button>
        )}
      </div>

      <div className="tool-categories-scroll">
        {CATEGORIES.map((cat) => (
          <div key={cat} className="tool-category-block">
            <div className="tool-cat-title">{cat}</div>
            <div className="tool-grid">
              {ALL_TOOLS.filter((t) => t.category === cat).map((tool) => {
                const isPinned = pinnedTools.includes(tool.id);
                const isActive = activeTool === tool.id;
                return (
                  <div key={tool.id} className={`tool-card ${isActive ? 'active' : ''}`}>
                    <button
                      type="button"
                      className="tool-card-btn"
                      onClick={() => {
                        onSelectTool(tool.id);
                        onClose?.();
                      }}
                    >
                      <span className="tool-icon">{tool.icon}</span>
                      <span className="tool-label">{tool.label}</span>
                    </button>
                    <button
                      type="button"
                      className={`tool-pin-btn ${isPinned ? 'pinned' : ''}`}
                      onClick={() => onTogglePin(tool.id)}
                      title={isPinned ? '빠른 툴바에서 제거' : '빠른 툴바에 고정'}
                    >
                      <Star size={12} fill={isPinned ? 'currentColor' : 'none'} />
                    </button>
                  </div>
                );
              })}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
};

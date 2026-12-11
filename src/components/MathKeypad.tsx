import React, { useState } from 'react';
import {
  Check,
  CornerDownLeft,
  Delete,
  Edit3,
  Keyboard,
  MoveLeft,
  MoveRight,
  Plus,
  RotateCcw,
  Star,
  X,
} from 'lucide-react';
import { KeypadKey } from '../types/math';
import { DEFAULT_CUSTOM_KEYS } from '../data/presets';

type KeypadTab = 'custom' | 'num' | 'func' | 'geo' | 'abc';

interface MathKeypadProps {
  customKeys: KeypadKey[];
  osKeyboardMode: boolean;
  onToggleOsKeyboard: () => void;
  onInsert: (text: string, cursorBack?: number) => void;
  onBackspace: () => void;
  onMoveCursor: (delta: number) => void;
  onSubmit: () => void;
  onClose: () => void;
  onUpdateCustomKeys: (keys: KeypadKey[]) => void;
}

const NUM_KEYS: KeypadKey[] = [
  { id: 'n_x', label: 'x', insert: 'x', category: 'var' },
  { id: 'n_y', label: 'y', insert: 'y', category: 'var' },
  { id: 'n_z', label: 'z', insert: 'z', category: 'var' },
  { id: 'n_pi', label: 'π', insert: 'pi', category: 'const' },
  { id: 'n_7', label: '7', insert: '7' },
  { id: 'n_8', label: '8', insert: '8' },
  { id: 'n_9', label: '9', insert: '9' },
  { id: 'n_div', label: '÷', insert: '/', category: 'op' },

  { id: 'n_lp', label: '(', insert: '(', category: 'op' },
  { id: 'n_rp', label: ')', insert: ')', category: 'op' },
  { id: 'n_sq', label: 'x²', insert: '^2', category: 'op' },
  { id: 'n_pow', label: 'xⁿ', insert: '^', category: 'op' },
  { id: 'n_4', label: '4', insert: '4' },
  { id: 'n_5', label: '5', insert: '5' },
  { id: 'n_6', label: '6', insert: '6' },
  { id: 'n_mul', label: '×', insert: '*', category: 'op' },

  { id: 'n_sqrt', label: '√', insert: 'sqrt()', cursorBack: 1, category: 'fn' },
  { id: 'n_abs', label: '|x|', insert: 'abs()', cursorBack: 1, category: 'fn' },
  { id: 'n_eq', label: '=', insert: ' = ', category: 'op' },
  { id: 'n_comma', label: ',', insert: ', ', category: 'op' },
  { id: 'n_1', label: '1', insert: '1' },
  { id: 'n_2', label: '2', insert: '2' },
  { id: 'n_3', label: '3', insert: '3' },
  { id: 'n_sub', label: '−', insert: '-', category: 'op' },

  { id: 'n_le', label: '≤', insert: ' <= ', category: 'op' },
  { id: 'n_ge', label: '≥', insert: ' >= ', category: 'op' },
  { id: 'n_e', label: 'e', insert: 'e', category: 'const' },
  { id: 'n_th', label: 'θ', insert: 'theta', category: 'var' },
  { id: 'n_0', label: '0', insert: '0' },
  { id: 'n_dot', label: '.', insert: '.' },
  { id: 'n_t', label: 't', insert: 't', category: 'var' },
  { id: 'n_add', label: '+', insert: '+', category: 'op' },
];

const FUNC_KEYS: KeypadKey[] = [
  { id: 'f_sin', label: 'sin', insert: 'sin()', cursorBack: 1, category: 'fn' },
  { id: 'f_cos', label: 'cos', insert: 'cos()', cursorBack: 1, category: 'fn' },
  { id: 'f_tan', label: 'tan', insert: 'tan()', cursorBack: 1, category: 'fn' },
  { id: 'f_ln', label: 'ln', insert: 'ln()', cursorBack: 1, category: 'fn' },
  { id: 'f_asin', label: 'arcsin', insert: 'arcsin()', cursorBack: 1, category: 'fn' },
  { id: 'f_acos', label: 'arccos', insert: 'arccos()', cursorBack: 1, category: 'fn' },
  { id: 'f_atan', label: 'arctan', insert: 'arctan()', cursorBack: 1, category: 'fn' },
  { id: 'f_log10', label: 'log₁₀', insert: 'log10()', cursorBack: 1, category: 'fn' },
  { id: 'f_exp', label: 'eˣ', insert: 'exp()', cursorBack: 1, category: 'fn' },
  { id: 'f_abs', label: 'abs', insert: 'abs()', cursorBack: 1, category: 'fn' },
  { id: 'f_floor', label: 'floor', insert: 'floor()', cursorBack: 1, category: 'fn' },
  { id: 'f_ceil', label: 'ceil', insert: 'ceil()', cursorBack: 1, category: 'fn' },
  { id: 'f_diff', label: '미분 d/dx', insert: 'Derivative()', cursorBack: 1, category: 'cmd' },
  { id: 'f_int', label: '부정적분 ∫', insert: 'Integral()', cursorBack: 1, category: 'cmd' },
  { id: 'f_defint', label: '정적분 ∫ₐᵇ', insert: 'Integral(f, , )', cursorBack: 3, category: 'cmd' },
  { id: 'f_tanline', label: '접선', insert: 'Tangent(P, f)', category: 'cmd' },
  { id: 'f_lim', label: '극한 lim', insert: 'Limit(, x, 0)', cursorBack: 7, category: 'cmd' },
  { id: 'f_tay', label: '테일러', insert: 'Taylor(, x, 0, 5)', cursorBack: 10, category: 'cmd' },
  { id: 'f_root', label: '실근 Roots', insert: 'Roots()', cursorBack: 1, category: 'cmd' },
  { id: 'f_ext', label: '극값', insert: 'Extremum()', cursorBack: 1, category: 'cmd' },
];

const GEO_KEYS: KeypadKey[] = [
  { id: 'g_pt', label: '(x, y)', insert: '(, )', cursorBack: 3, category: 'cmd' },
  { id: 'g_pt3', label: '(x, y, z)', insert: '(, , )', cursorBack: 5, category: 'cmd' },
  { id: 'g_line', label: 'Line(A,B)', insert: 'Line(, )', cursorBack: 3, category: 'cmd' },
  { id: 'g_seg', label: 'Segment', insert: 'Segment(, )', cursorBack: 3, category: 'cmd' },
  { id: 'g_vec', label: 'Vector', insert: 'Vector(, )', cursorBack: 3, category: 'cmd' },
  { id: 'g_circ', label: 'Circle', insert: 'Circle(, )', cursorBack: 3, category: 'cmd' },
  { id: 'g_mid', label: 'Midpoint', insert: 'Midpoint(, )', cursorBack: 3, category: 'cmd' },
  { id: 'g_int', label: 'Intersect', insert: 'Intersect(, )', cursorBack: 3, category: 'cmd' },
  { id: 'g_perp', label: '수선 Perp', insert: 'PerpendicularLine(, )', cursorBack: 3, category: 'cmd' },
  { id: 'g_par', label: '평행선', insert: 'ParallelLine(, )', cursorBack: 3, category: 'cmd' },
  { id: 'g_poly', label: 'Polygon', insert: 'Polygon(, , )', cursorBack: 5, category: 'cmd' },
  { id: 'g_ang', label: 'Angle', insert: 'Angle(, , )', cursorBack: 5, category: 'cmd' },
  { id: 'g_solve', label: 'Solve', insert: 'Solve(, x)', cursorBack: 4, category: 'cmd' },
  { id: 'g_fac', label: 'Factor', insert: 'Factor()', cursorBack: 1, category: 'cmd' },
  { id: 'g_exp', label: 'Expand', insert: 'Expand()', cursorBack: 1, category: 'cmd' },
  { id: 'g_simp', label: 'Simplify', insert: 'Simplify()', cursorBack: 1, category: 'cmd' },
  { id: 'g_sph', label: '3D Sphere', insert: 'Sphere((0,0,0), 2)', category: 'cmd' },
  { id: 'g_surf', label: '3D z=f(x,y)', insert: 'z = ', category: 'cmd' },
  { id: 'g_curv', label: 'Curve(t)', insert: 'Curve(cos(t), sin(t), t, 0, 2*pi)', category: 'cmd' },
  { id: 'g_fit', label: 'FitLine', insert: 'FitLine({})', cursorBack: 2, category: 'cmd' },
];

const ABC_ROWS = [
  ['q', 'w', 'e', 'r', 't', 'y', 'u', 'i', 'o', 'p'],
  ['a', 's', 'd', 'f', 'g', 'h', 'j', 'k', 'l', '='],
  ['A', 'B', 'C', 'D', 'P', 'Q', 'z', 'x', 'c', 'v'],
  ['(', ')', '{', '}', '[', ']', ',', '.', ' ', 'θ'],
];

export const MathKeypad: React.FC<MathKeypadProps> = ({
  customKeys,
  osKeyboardMode,
  onToggleOsKeyboard,
  onInsert,
  onBackspace,
  onMoveCursor,
  onSubmit,
  onClose,
  onUpdateCustomKeys,
}) => {
  const [tab, setTab] = useState<KeypadTab>('num');
  const [editingCustom, setEditingCustom] = useState(false);
  const [newLabel, setNewLabel] = useState('');
  const [newInsert, setNewInsert] = useState('');

  const addCustomKey = () => {
    if (!newLabel.trim() || !newInsert) return;
    const item: KeypadKey = {
      id: `ck_${Date.now().toString(36)}`,
      label: newLabel.trim(),
      insert: newInsert,
      cursorBack: newInsert.endsWith('()') ? 1 : 0,
      category: 'cmd',
    };
    onUpdateCustomKeys([...customKeys, item]);
    setNewLabel('');
    setNewInsert('');
  };

  const removeCustomKey = (id: string) => {
    onUpdateCustomKeys(customKeys.filter((k) => k.id !== id));
  };

  return (
    <div className="math-keypad" onPointerDown={(e) => e.stopPropagation()}>
      {/* Tab Header */}
      <div className="keypad-tabs">
        <div className="keypad-tab-group">
          <button
            type="button"
            className={`kp-tab ${tab === 'custom' ? 'active' : ''}`}
            onClick={() => setTab('custom')}
          >
            <Star size={13} />
            <span>내 패드</span>
          </button>
          <button
            type="button"
            className={`kp-tab ${tab === 'num' ? 'active' : ''}`}
            onClick={() => setTab('num')}
          >
            123
          </button>
          <button
            type="button"
            className={`kp-tab ${tab === 'func' ? 'active' : ''}`}
            onClick={() => setTab('func')}
          >
            f(x)
          </button>
          <button
            type="button"
            className={`kp-tab ${tab === 'geo' ? 'active' : ''}`}
            onClick={() => setTab('geo')}
          >
            기하·CAS
          </button>
          <button
            type="button"
            className={`kp-tab ${tab === 'abc' ? 'active' : ''}`}
            onClick={() => setTab('abc')}
          >
            abc
          </button>
        </div>

        <div className="keypad-header-actions">
          {tab === 'custom' && (
            <button
              type="button"
              className={`kp-mini-btn ${editingCustom ? 'active' : ''}`}
              onClick={() => setEditingCustom(!editingCustom)}
              title="내 키패드 편집"
            >
              {editingCustom ? <Check size={14} /> : <Edit3 size={14} />}
            </button>
          )}
          <button
            type="button"
            className={`kp-mini-btn ${osKeyboardMode ? 'active' : ''}`}
            onClick={onToggleOsKeyboard}
            title="시스템 키보드 사용 전환"
          >
            <Keyboard size={15} />
          </button>
          <button type="button" className="kp-mini-btn" onClick={onClose} title="키패드 닫기">
            <X size={15} />
          </button>
        </div>
      </div>

      {/* Main Key Area */}
      <div className="keypad-body">
        {tab === 'custom' && (
          <div className="kp-custom-wrap">
            {editingCustom && (
              <div className="kp-custom-editor">
                <input
                  type="text"
                  className="ui-input"
                  placeholder="버튼 이름 (예: 접선)"
                  value={newLabel}
                  onChange={(e) => setNewLabel(e.target.value)}
                />
                <input
                  type="text"
                  className="ui-input mono"
                  placeholder="입력될 식 (예: Tangent(P, f))"
                  value={newInsert}
                  onChange={(e) => setNewInsert(e.target.value)}
                />
                <button type="button" className="primary-pill-btn" onClick={addCustomKey}>
                  <Plus size={14} />
                  <span>추가</span>
                </button>
                <button
                  type="button"
                  className="kp-mini-btn"
                  title="기본 패드로 복원"
                  onClick={() => onUpdateCustomKeys(DEFAULT_CUSTOM_KEYS)}
                >
                  <RotateCcw size={14} />
                </button>
              </div>
            )}
            <div className="kp-grid-4">
              {customKeys.map((k) => (
                <div key={k.id} className="kp-key-slot">
                  <button
                    type="button"
                    className={`kp-key cat-${k.category || 'default'}`}
                    onClick={() => !editingCustom && onInsert(k.insert, k.cursorBack)}
                  >
                    {k.label}
                  </button>
                  {editingCustom && (
                    <button
                      type="button"
                      className="kp-remove-badge"
                      onClick={() => removeCustomKey(k.id)}
                    >
                      <X size={10} />
                    </button>
                  )}
                </div>
              ))}
            </div>
          </div>
        )}

        {tab === 'num' && (
          <div className="kp-grid-8">
            {NUM_KEYS.map((k) => (
              <button
                key={k.id}
                type="button"
                className={`kp-key cat-${k.category || 'num'}`}
                onClick={() => onInsert(k.insert, k.cursorBack)}
              >
                {k.label}
              </button>
            ))}
          </div>
        )}

        {tab === 'func' && (
          <div className="kp-grid-4">
            {FUNC_KEYS.map((k) => (
              <button
                key={k.id}
                type="button"
                className={`kp-key cat-${k.category || 'fn'}`}
                onClick={() => onInsert(k.insert, k.cursorBack)}
              >
                {k.label}
              </button>
            ))}
          </div>
        )}

        {tab === 'geo' && (
          <div className="kp-grid-4">
            {GEO_KEYS.map((k) => (
              <button
                key={k.id}
                type="button"
                className={`kp-key cat-${k.category || 'cmd'}`}
                onClick={() => onInsert(k.insert, k.cursorBack)}
              >
                {k.label}
              </button>
            ))}
          </div>
        )}

        {tab === 'abc' && (
          <div className="kp-abc-rows">
            {ABC_ROWS.map((row, idx) => (
              <div key={idx} className="kp-abc-row">
                {row.map((ch) => (
                  <button
                    key={ch}
                    type="button"
                    className="kp-key mono"
                    onClick={() => onInsert(ch === 'θ' ? 'theta' : ch)}
                  >
                    {ch === ' ' ? '␣' : ch}
                  </button>
                ))}
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Bottom Action Strip (Thumb-friendly navigation + Backspace + Enter) */}
      <div className="keypad-footer">
        <button type="button" className="kp-action-btn" onClick={() => onMoveCursor(-1)} aria-label="왼쪽 이동">
          <MoveLeft size={18} />
        </button>
        <button type="button" className="kp-action-btn" onClick={() => onMoveCursor(1)} aria-label="오른쪽 이동">
          <MoveRight size={18} />
        </button>
        <button type="button" className="kp-action-btn" onClick={onBackspace} aria-label="지우기">
          <Delete size={18} />
        </button>
        <button type="button" className="kp-enter-btn" onClick={onSubmit}>
          <CornerDownLeft size={17} />
          <span>실행</span>
        </button>
      </div>
    </div>
  );
};

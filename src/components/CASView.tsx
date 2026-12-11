import React from 'react';
import { LineChart, Plus, Trash2 } from 'lucide-react';
import { CASRow, MathObject } from '../types/math';
import { evaluateCAS } from '../engine/cas';
import { MathDisplay } from './MathDisplay';

interface CASViewProps {
  rows: CASRow[];
  objects: MathObject[];
  onChangeRows: (rows: CASRow[]) => void;
  onPlotExpr: (expr: string) => void;
  onRequestInputFocus?: (prefill: string) => void;
}

const CAS_EXAMPLES = [
  { label: '도함수', cmd: 'Derivative(x^3 + sin(2*x))' },
  { label: '부정적분', cmd: 'Integral(x * cos(x))' },
  { label: '정적분', cmd: 'Integral(x^2, 0, 3)' },
  { label: '방정식', cmd: 'Solve(x^2 - 5*x + 6 = 0, x)' },
  { label: '인수분해', cmd: 'Factor(x^3 - 1)' },
  { label: '극한', cmd: 'Limit(sin(x)/x, x, 0)' },
  { label: '테일러', cmd: 'Taylor(sin(x), x, 0, 5)' },
];

export const CASView: React.FC<CASViewProps> = ({
  rows,
  objects,
  onChangeRows,
  onPlotExpr,
  onRequestInputFocus,
}) => {
  const buildContext = () => {
    const fnDefs: Record<string, { variable: string; expr: string }> = {};
    const vars: Record<string, number> = {};
    for (const o of objects) {
      if (o.kind === 'function') fnDefs[o.name] = { variable: o.variable, expr: o.expr };
      if (o.kind === 'slider') vars[o.name] = o.value;
    }
    return { fnDefs, vars };
  };

  const runExample = (cmd: string) => {
    const { fnDefs, vars } = buildContext();
    const res = evaluateCAS(cmd, fnDefs, vars);
    const newRow: CASRow = {
      id: `cas_${Date.now().toString(36)}`,
      input: cmd,
      outputText: res.outputText,
      outputLatex: res.outputLatex,
      numericText: res.numericText,
      error: res.error,
      timestamp: Date.now(),
    };
    onChangeRows([...rows, newRow]);
  };

  const removeRow = (id: string) => {
    onChangeRows(rows.filter((r) => r.id !== id));
  };

  return (
    <div className="cas-view">
      <div className="cas-examples-bar">
        {CAS_EXAMPLES.map((ex) => (
          <button
            key={ex.cmd}
            type="button"
            className="chip-btn"
            onClick={() => runExample(ex.cmd)}
            title={ex.cmd}
          >
            <Plus size={13} />
            <span>{ex.label}</span>
          </button>
        ))}
      </div>

      <div className="cas-list">
        {rows.length === 0 ? (
          <div className="empty-state-box">
            <p className="empty-title">기호 연산(CAS) 계산기</p>
            <p className="empty-sub">
              하단 입력창에 <code>Derivative(...)</code>, <code>Integral(...)</code>,{' '}
              <code>Solve(...)</code>, <code>Factor(...)</code>, <code>Limit(...)</code> 또는
              위 예시 버튼을 눌러 바로 실행해 보세요.
            </p>
            {onRequestInputFocus && (
              <button
                type="button"
                className="primary-pill-btn"
                onClick={() => onRequestInputFocus('Derivative(')}
              >
                수식 입력하기
              </button>
            )}
          </div>
        ) : (
          rows.map((row, idx) => (
            <div key={row.id} className="cas-card">
              <div className="cas-card-head">
                <span className="cas-index mono">#{idx + 1}</span>
                <button
                  type="button"
                  className="cas-input-btn mono"
                  onClick={() => onRequestInputFocus?.(row.input)}
                  title="탭하여 다시 편집"
                >
                  {row.input}
                </button>
                <button
                  type="button"
                  className="icon-btn-sm"
                  aria-label="삭제"
                  onClick={() => removeRow(row.id)}
                >
                  <Trash2 size={15} />
                </button>
              </div>
              {row.error ? (
                <div className="cas-error">{row.error}</div>
              ) : (
                <div className="cas-result-row">
                  <div className="cas-latex">
                    <MathDisplay latex={row.outputLatex || row.outputText} />
                  </div>
                  <div className="cas-meta-actions">
                    {row.numericText && (
                      <span className="cas-approx mono">≈ {row.numericText}</span>
                    )}
                    {row.outputText && !row.outputText.includes('=') && !row.outputText.includes('{') && (
                      <button
                        type="button"
                        className="mini-action-btn"
                        onClick={() => onPlotExpr(row.outputText.replace(/\s*\+\s*C$/, ''))}
                      >
                        <LineChart size={13} />
                        <span>그래프</span>
                      </button>
                    )}
                  </div>
                </div>
              )}
            </div>
          ))
        )}
      </div>
    </div>
  );
};

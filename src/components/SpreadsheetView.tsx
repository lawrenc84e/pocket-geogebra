import React, { useMemo, useState } from 'react';
import { LineChart, Sparkles, Table2, Trash2 } from 'lucide-react';
import { SpreadsheetData, Vec2 } from '../types/math';
import {
  cellId,
  extractPointsFromColumns,
  recomputeSpreadsheet,
  SPREADSHEET_COLS,
  SPREADSHEET_ROWS,
} from '../engine/spreadsheet';
import {
  fitExponentialRegression,
  fitLinearRegression,
  fitPolynomialRegression,
} from '../engine/regression';
import { formatNumber } from '../engine/expression';

interface SpreadsheetViewProps {
  data: SpreadsheetData;
  onChange: (next: SpreadsheetData) => void;
  onPlotPoints: (pts: Vec2[], label: string) => void;
  onPlotRegression: (pts: Vec2[], ptsLabel: string, expr: string, regLabel: string) => void;
}

export const SpreadsheetView: React.FC<SpreadsheetViewProps> = ({
  data,
  onChange,
  onPlotPoints,
  onPlotRegression,
}) => {
  const [selectedCell, setSelectedCell] = useState<string>('A1');
  const [draftFormula, setDraftFormula] = useState<string>(data['A1']?.raw ?? '');

  const computed = useMemo(() => recomputeSpreadsheet(data), [data]);
  const pointsAB = useMemo(() => extractPointsFromColumns(computed, 'A', 'B'), [computed]);

  const commitCell = (id: string, raw: string, baseData: SpreadsheetData = data): SpreadsheetData => {
    const prevRaw = baseData[id]?.raw ?? '';
    if (prevRaw === raw) return baseData;
    const next: SpreadsheetData = { ...baseData };
    if (raw.trim() === '') delete next[id];
    else next[id] = { raw, value: null };
    const recomputed = recomputeSpreadsheet(next);
    onChange(recomputed);
    return recomputed;
  };

  const selectCell = (id: string, sourceData: SpreadsheetData = data) => {
    const latest = id !== selectedCell ? commitCell(selectedCell, draftFormula, sourceData) : sourceData;
    setSelectedCell(id);
    setDraftFormula(latest[id]?.raw ?? '');
  };

  const fillSampleData = () => {
    const sample: SpreadsheetData = {
      A1: { raw: '1', value: 1 },
      A2: { raw: '2', value: 2 },
      A3: { raw: '3', value: 3 },
      A4: { raw: '4', value: 4 },
      A5: { raw: '5', value: 5 },
      B1: { raw: '2.1', value: 2.1 },
      B2: { raw: '3.9', value: 3.9 },
      B3: { raw: '6.2', value: 6.2 },
      B4: { raw: '7.8', value: 7.8 },
      B5: { raw: '10.3', value: 10.3 },
      C1: { raw: '=MEAN(B1:B5)', value: null },
      C2: { raw: '=STDEV(B1:B5)', value: null },
    };
    const res = recomputeSpreadsheet(sample);
    onChange(res);
    setDraftFormula(res[selectedCell]?.raw ?? '');
  };

  const runFit = (kind: 'linear' | 'quad' | 'exp') => {
    if (pointsAB.length < 2) return;
    if (kind === 'linear') {
      const r = fitLinearRegression(pointsAB);
      if (r) {
        onPlotRegression(pointsAB, '표 데이터 (A,B)', r.expr, `선형 회귀 (R²=${formatNumber(r.rSquared, 3)})`);
      }
    } else if (kind === 'quad') {
      const r = fitPolynomialRegression(pointsAB, 2);
      if (r) {
        onPlotRegression(pointsAB, '표 데이터 (A,B)', r.expr, `2차 회귀 (R²=${formatNumber(r.rSquared, 3)})`);
      }
    } else {
      const r = fitExponentialRegression(pointsAB);
      if (r) {
        onPlotRegression(pointsAB, '표 데이터 (A,B)', r.expr, `지수 회귀 (R²=${formatNumber(r.rSquared, 3)})`);
      }
    }
  };

  return (
    <div className="sheet-view">
      {/* Quick Actions */}
      <div className="sheet-actions-bar">
        <button type="button" className="chip-btn" onClick={fillSampleData}>
          <Sparkles size={13} />
          <span>예시 데이터</span>
        </button>
        <button
          type="button"
          className="chip-btn"
          disabled={pointsAB.length === 0}
          onClick={() => onPlotPoints(pointsAB, '표 데이터 (A,B)')}
        >
          <Table2 size={13} />
          <span>점 플롯 ({pointsAB.length})</span>
        </button>
        <button
          type="button"
          className="chip-btn"
          disabled={pointsAB.length < 2}
          onClick={() => runFit('linear')}
        >
          <LineChart size={13} />
          <span>선형 회귀</span>
        </button>
        <button
          type="button"
          className="chip-btn"
          disabled={pointsAB.length < 3}
          onClick={() => runFit('quad')}
        >
          <LineChart size={13} />
          <span>2차 회귀</span>
        </button>
        <button
          type="button"
          className="chip-btn"
          disabled={pointsAB.length < 2}
          onClick={() => runFit('exp')}
        >
          <LineChart size={13} />
          <span>지수 회귀</span>
        </button>
        <button
          type="button"
          className="chip-btn danger"
          onClick={() => {
            onChange({});
            setDraftFormula('');
          }}
        >
          <Trash2 size={13} />
          <span>초기화</span>
        </button>
      </div>

      {/* Formula Bar */}
      <div className="sheet-formula-bar">
        <span className="sheet-cell-badge mono">{selectedCell}</span>
        <input
          type="text"
          className="sheet-formula-input mono"
          placeholder="값 또는 수식 (=A1*2, =SUM(A1:A5), =MEAN(B1:B5))"
          value={draftFormula}
          onChange={(e) => setDraftFormula(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') commitCell(selectedCell, draftFormula);
          }}
          onBlur={() => commitCell(selectedCell, draftFormula)}
        />
      </div>

      {/* Scrollable Grid */}
      <div className="sheet-grid-scroll">
        <table className="sheet-table">
          <thead>
            <tr>
              <th className="sheet-corner">#</th>
              {SPREADSHEET_COLS.map((c) => (
                <th key={c}>{c}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {Array.from({ length: SPREADSHEET_ROWS }, (_, rIdx) => {
              const rowNum = rIdx + 1;
              return (
                <tr key={rowNum}>
                  <td className="sheet-row-header mono">{rowNum}</td>
                  {SPREADSHEET_COLS.map((col) => {
                    const id = cellId(col, rowNum);
                    const cell = computed[id];
                    const isSel = selectedCell === id;
                    const display =
                      cell?.value === null || cell?.value === undefined
                        ? ''
                        : typeof cell.value === 'number'
                          ? formatNumber(cell.value, 4)
                          : String(cell.value);
                    return (
                      <td
                        key={id}
                        className={`sheet-cell ${isSel ? 'selected' : ''} ${cell?.error ? 'error' : ''}`}
                        onClick={() => selectCell(id)}
                      >
                        {isSel ? (
                          <input
                            type="text"
                            className="sheet-inline-input mono"
                            value={draftFormula}
                            autoFocus
                            onChange={(e) => setDraftFormula(e.target.value)}
                            onBlur={() => commitCell(id, draftFormula)}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') {
                                const latest = commitCell(id, draftFormula);
                                const nextRow = Math.min(SPREADSHEET_ROWS, rowNum + 1);
                                selectCell(cellId(col, nextRow), latest);
                              }
                            }}
                          />
                        ) : (
                          <span className="mono">{display}</span>
                        )}
                      </td>
                    );
                  })}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
};

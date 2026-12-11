import type { SpreadsheetData, Vec2 } from '../types/math';
import { createBaseScope, evalNumeric } from './expression';

export const SPREADSHEET_COLS = ['A', 'B', 'C', 'D', 'E', 'F'];
export const SPREADSHEET_ROWS = 20;

export function cellId(col: string, row: number): string {
  return `${col}${row}`;
}

function expandRange(startRef: string, endRef: string): string[] {
  const m1 = startRef.match(/^([A-Z])(\d+)$/);
  const m2 = endRef.match(/^([A-Z])(\d+)$/);
  if (!m1 || !m2) return [];
  const c1 = m1[1].charCodeAt(0);
  const r1 = Number(m1[2]);
  const c2 = m2[1].charCodeAt(0);
  const r2 = Number(m2[2]);
  const out: string[] = [];
  for (let c = Math.min(c1, c2); c <= Math.max(c1, c2); c++) {
    for (let r = Math.min(r1, r2); r <= Math.max(r1, r2); r++) {
      out.push(`${String.fromCharCode(c)}${r}`);
    }
  }
  return out;
}

export function recomputeSpreadsheet(data: SpreadsheetData): SpreadsheetData {
  const result: SpreadsheetData = {};
  const cache = new Map<string, number | string | null>();
  const visiting = new Set<string>();

  const evalCell = (ref: string): number | string | null => {
    if (cache.has(ref)) return cache.get(ref) ?? null;
    if (visiting.has(ref)) return '#CYCLE!';
    const cell = data[ref];
    if (!cell || cell.raw.trim() === '') {
      cache.set(ref, null);
      return null;
    }

    const raw = cell.raw.trim();
    if (!raw.startsWith('=')) {
      const n = Number(raw);
      const val = raw !== '' && Number.isFinite(n) ? n : raw;
      cache.set(ref, val);
      return val;
    }

    visiting.add(ref);
    let expr = raw.slice(1).trim();

    const getRangeNums = (a: string, b: string): number[] => {
      const refs = expandRange(a, b);
      const nums: number[] = [];
      for (const r of refs) {
        const v = evalCell(r);
        if (typeof v === 'number' && Number.isFinite(v)) nums.push(v);
      }
      return nums;
    };

    // Aggregate functions: SUM(A1:A5), MEAN(...), AVG(...), MEDIAN(...), STDEV(...), MIN(...), MAX(...), COUNT(...)
    expr = expr.replace(
      /\b(SUM|MEAN|AVG|AVERAGE|MEDIAN|STDEV|SD|MIN|MAX|COUNT)\(\s*([A-Z]\d+)\s*:\s*([A-Z]\d+)\s*\)/gi,
      (_m, fnName: string, r1: string, r2: string) => {
        const nums = getRangeNums(r1.toUpperCase(), r2.toUpperCase());
        const fn = fnName.toUpperCase();
        if (fn === 'COUNT') return String(nums.length);
        if (nums.length === 0) return 'NaN';
        if (fn === 'SUM') return String(nums.reduce((s, v) => s + v, 0));
        if (fn === 'MIN') return String(Math.min(...nums));
        if (fn === 'MAX') return String(Math.max(...nums));
        const mean = nums.reduce((s, v) => s + v, 0) / nums.length;
        if (fn === 'MEAN' || fn === 'AVG' || fn === 'AVERAGE') return String(mean);
        if (fn === 'MEDIAN') {
          const sorted = [...nums].sort((a, b) => a - b);
          const mid = Math.floor(sorted.length / 2);
          return String(sorted.length % 2 === 1 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2);
        }
        if (fn === 'STDEV' || fn === 'SD') {
          if (nums.length < 2) return '0';
          const variance = nums.reduce((s, v) => s + (v - mean) ** 2, 0) / (nums.length - 1);
          return String(Math.sqrt(variance));
        }
        return 'NaN';
      },
    );

    // Substitute individual cell refs A1, B2...
    const vars: Record<string, number> = {};
    expr = expr.replace(/\b([A-Z])(\d+)\b/g, (full, col: string, row: string) => {
      const id = `${col}${row}`;
      const val = evalCell(id);
      if (typeof val === 'number' && Number.isFinite(val)) {
        vars[`__cell_${id}`] = val;
        return `__cell_${id}`;
      }
      return 'NaN';
    });

    const num = evalNumeric(expr, createBaseScope(vars));
    visiting.delete(ref);
    const out = Number.isFinite(num) ? Number(num.toFixed(6)) : '#ERR';
    cache.set(ref, out);
    return out;
  };

  for (const key of Object.keys(data)) {
    const val = evalCell(key);
    result[key] = {
      raw: data[key].raw,
      value: val,
      error: val === '#ERR' || val === '#CYCLE!' ? String(val) : undefined,
    };
  }
  return result;
}

export function extractPointsFromColumns(
  data: SpreadsheetData,
  colX = 'A',
  colY = 'B',
): Vec2[] {
  const pts: Vec2[] = [];
  for (let r = 1; r <= SPREADSHEET_ROWS; r++) {
    const cx = data[cellId(colX, r)]?.value;
    const cy = data[cellId(colY, r)]?.value;
    if (typeof cx === 'number' && typeof cy === 'number' && Number.isFinite(cx) && Number.isFinite(cy)) {
      pts.push({ x: cx, y: cy });
    }
  }
  return pts;
}

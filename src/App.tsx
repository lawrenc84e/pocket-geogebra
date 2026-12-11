import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Box,
  Calculator,
  ChevronDown,
  ChevronUp,
  FunctionSquare,
  Grid,
  Home,
  LayoutGrid,
  Plus,
  Redo2,
  Settings,
  Sigma,
  SlidersHorizontal,
  Table2,
  Undo2,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import {
  AppSettings,
  CASRow,
  MathObject,
  PointListObject,
  PointObject,
  ProbabilityState,
  SheetSnap,
  SliderObject,
  SpreadsheetData,
  ToolId,
  Vec2,
  ViewMode,
  Viewport2D,
  Viewport3D,
} from './types/math';
import {
  buildPresetObjects,
  DEFAULT_PROBABILITY,
  DEFAULT_SETTINGS,
  PRESETS,
  PresetItem,
} from './data/presets';
import { nextId, parseInputToObjects, pickColor } from './engine/commandParser';
import { getNextObjectName, recomputeAllObjects } from './engine/evaluator';
import { evaluateCAS } from './engine/cas';
import { Canvas2D } from './components/Canvas2D';
import { Canvas3D } from './components/Canvas3D';
import { AlgebraList } from './components/AlgebraList';
import { ALL_TOOLS, ToolPalette } from './components/ToolPalette';
import { MathKeypad } from './components/MathKeypad';
import { CASView } from './components/CASView';
import { ProbabilityView } from './components/ProbabilityView';
import { SpreadsheetView } from './components/SpreadsheetView';
import { SettingsModal } from './components/SettingsModal';

const SETTINGS_KEY = 'geopocket.settings.v1';
const WORKSPACE_KEY = 'geopocket.workspace.v1';

const DEFAULT_VP2D: Viewport2D = { centerX: 0, centerY: 0, scale: 52 };
const DEFAULT_VP3D: Viewport3D = {
  theta: Math.PI / 4,
  phi: Math.PI / 3,
  distance: 14,
  target: [0, 0, 0],
};

function loadInitialSettings(): AppSettings {
  try {
    const raw = localStorage.getItem(SETTINGS_KEY);
    if (!raw) return DEFAULT_SETTINGS;
    return { ...DEFAULT_SETTINGS, ...JSON.parse(raw) };
  } catch {
    return DEFAULT_SETTINGS;
  }
}

function loadInitialWorkspace(): {
  objects: MathObject[];
  casRows: CASRow[];
  spreadsheet: SpreadsheetData;
  probability: ProbabilityState;
  viewport2D: Viewport2D;
  viewport3D: Viewport3D;
} {
  try {
    const raw = localStorage.getItem(WORKSPACE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      return {
        objects: recomputeAllObjects(parsed.objects || []),
        casRows: parsed.casRows || [],
        spreadsheet: parsed.spreadsheet || {},
        probability: parsed.probability || DEFAULT_PROBABILITY,
        viewport2D: parsed.viewport2D || DEFAULT_VP2D,
        viewport3D: parsed.viewport3D || DEFAULT_VP3D,
      };
    }
  } catch {
    // ignore corrupted storage
  }
  return {
    objects: buildPresetObjects(PRESETS[0].commands),
    casRows: [],
    spreadsheet: {},
    probability: DEFAULT_PROBABILITY,
    viewport2D: DEFAULT_VP2D,
    viewport3D: DEFAULT_VP3D,
  };
}

export function App() {
  const initial = useMemo(() => loadInitialWorkspace(), []);
  const [settings, setSettings] = useState<AppSettings>(loadInitialSettings);
  const [viewMode, setViewMode] = useState<ViewMode>('2d');
  const [objects, setObjects] = useState<MathObject[]>(initial.objects);
  const [historyState, setHistoryState] = useState<{
    entries: MathObject[][];
    index: number;
  }>({ entries: [initial.objects], index: 0 });

  const [viewport2D, setViewport2D] = useState<Viewport2D>(initial.viewport2D);
  const [viewport3D, setViewport3D] = useState<Viewport3D>(initial.viewport3D);
  const [casRows, setCasRows] = useState<CASRow[]>(initial.casRows);
  const [spreadsheet, setSpreadsheet] = useState<SpreadsheetData>(initial.spreadsheet);
  const [probability, setProbability] = useState<ProbabilityState>(initial.probability);

  const [activeTool, setActiveTool] = useState<ToolId>('move');
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [sheetSnap, setSheetSnap] = useState<SheetSnap>('half');
  const [drawerTab, setDrawerTab] = useState<'algebra' | 'tools'>('algebra');

  const [exprInput, setExprInput] = useState('');
  const [inputError, setInputError] = useState<string | null>(null);
  const [keypadOpen, setKeypadOpen] = useState(false);
  const [osKeyboardMode, setOsKeyboardMode] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [radiusModalCenter, setRadiusModalCenter] = useState<PointObject | null>(null);
  const [radiusDraft, setRadiusDraft] = useState('3');
  const [toastMsg, setToastMsg] = useState<string | null>(null);

  const inputRef = useRef<HTMLInputElement | null>(null);
  const sheetDragRef = useRef<{ startY: number; startSnap: SheetSnap } | null>(null);

  const showToast = useCallback((msg: string) => {
    setToastMsg(msg);
  }, []);

  useEffect(() => {
    if (!toastMsg) return;
    const t = setTimeout(() => setToastMsg(null), 2600);
    return () => clearTimeout(t);
  }, [toastMsg]);

  // Apply theme & accent tokens to document root
  useEffect(() => {
    document.documentElement.setAttribute('data-theme', settings.theme);
    document.documentElement.style.setProperty('--accent', settings.accentColor);
    try {
      localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
    } catch {
      // ignore storage quota
    }
  }, [settings]);

  // Persist workspace
  useEffect(() => {
    const timer = setTimeout(() => {
      try {
        localStorage.setItem(
          WORKSPACE_KEY,
          JSON.stringify({
            objects,
            casRows,
            spreadsheet,
            probability,
            viewport2D,
            viewport3D,
          }),
        );
      } catch {
        // ignore
      }
    }, 300);
    return () => clearTimeout(timer);
  }, [objects, casRows, spreadsheet, probability, viewport2D, viewport3D]);

  const commitObjects = useCallback(
    (next: MathObject[], recordHistory = true) => {
      const recomputed = recomputeAllObjects(next, {
        angleUnit: settings.angleUnit,
        decimals: settings.decimalPlaces,
      });
      setObjects(recomputed);
      if (recordHistory) {
        setHistoryState((prev) => {
          const sliced = prev.entries.slice(0, prev.index + 1);
          const updated = [...sliced, recomputed].slice(-40);
          return { entries: updated, index: updated.length - 1 };
        });
      }
    },
    [settings.angleUnit, settings.decimalPlaces],
  );

  // Recompute existing objects immediately when unit/precision display settings change
  useEffect(() => {
    setObjects((prev) =>
      recomputeAllObjects(prev, {
        angleUnit: settings.angleUnit,
        decimals: settings.decimalPlaces,
      }),
    );
  }, [settings.angleUnit, settings.decimalPlaces]);

  const handleUndo = () => {
    if (historyState.index <= 0) return;
    const idx = historyState.index - 1;
    setHistoryState((prev) => ({ ...prev, index: idx }));
    setObjects(
      recomputeAllObjects(historyState.entries[idx], {
        angleUnit: settings.angleUnit,
        decimals: settings.decimalPlaces,
      }),
    );
  };

  const handleRedo = () => {
    if (historyState.index >= historyState.entries.length - 1) return;
    const idx = historyState.index + 1;
    setHistoryState((prev) => ({ ...prev, index: idx }));
    setObjects(
      recomputeAllObjects(historyState.entries[idx], {
        angleUnit: settings.angleUnit,
        decimals: settings.decimalPlaces,
      }),
    );
  };

  // Slider animation loop
  const hasPlayingSliders = useMemo(
    () => objects.some((o) => o.kind === 'slider' && o.playing),
    [objects],
  );
  const dirMapRef = useRef(new Map<string, number>());

  useEffect(() => {
    if (!hasPlayingSliders) return;
    let rafId = 0;
    let last = performance.now();

    const tick = (now: number) => {
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;

      setObjects((prev) => {
        const next = prev.map((o) => {
          if (o.kind !== 'slider' || !o.playing) return o;
          const span = Math.max(0.1, o.max - o.min);
          let dir = dirMapRef.current.get(o.id) ?? 1;
          let val = o.value + dir * o.speed * (span / 5) * dt;
          if (val >= o.max) {
            if (o.oscillate) {
              val = o.max;
              dir = -1;
            } else {
              val = o.min;
            }
          } else if (val <= o.min) {
            if (o.oscillate) {
              val = o.min;
              dir = 1;
            } else {
              val = o.max;
            }
          }
          dirMapRef.current.set(o.id, dir);
          return { ...o, value: Number(val.toFixed(4)) };
        });
        return recomputeAllObjects(next, {
          angleUnit: settings.angleUnit,
          decimals: settings.decimalPlaces,
        });
      });

      rafId = requestAnimationFrame(tick);
    };

    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [hasPlayingSliders, settings.angleUnit, settings.decimalPlaces]);

  // Submit expression in 2D / 3D / CAS
  const submitExpression = useCallback(
    (overrideText?: string) => {
      const raw = (overrideText ?? exprInput).trim();
      if (!raw) return;
      setInputError(null);

      if (viewMode === 'cas') {
        const fnDefs: Record<string, { variable: string; expr: string }> = {};
        const vars: Record<string, number> = {};
        for (const o of objects) {
          if (o.kind === 'function') fnDefs[o.name] = { variable: o.variable, expr: o.expr };
          if (o.kind === 'slider') vars[o.name] = o.value;
        }
        const res = evaluateCAS(raw, fnDefs, vars);
        const row: CASRow = {
          id: nextId('cas'),
          input: raw,
          outputText: res.outputText,
          outputLatex: res.outputLatex,
          numericText: res.numericText,
          error: res.error,
          timestamp: Date.now(),
        };
        setCasRows((prev) => [...prev, row]);
        if (!overrideText) setExprInput('');
        return;
      }

      const parsed = parseInputToObjects(
        raw,
        objects,
        settings.lineWidth,
        settings.pointSize,
      );
      if (parsed.error && parsed.created.length === 0) {
        setInputError(parsed.error);
        return;
      }
      if (parsed.created.length > 0) {
        commitObjects([...objects, ...parsed.created], true);
        if (!overrideText) setExprInput('');
        if (parsed.switchView === '3d' && viewMode !== '3d') {
          setViewMode('3d');
          showToast('3D 객체가 추가되어 3D 공간으로 전환했습니다.');
        }
      }
    },
    [commitObjects, exprInput, objects, settings.lineWidth, settings.pointSize, showToast, viewMode],
  );

  // Keypad insertion at cursor position
  const insertAtCursor = (text: string, cursorBack = 0) => {
    const el = inputRef.current;
    if (!el) {
      setExprInput((prev) => prev + text);
      return;
    }
    const start = el.selectionStart ?? exprInput.length;
    const end = el.selectionEnd ?? exprInput.length;
    const next = exprInput.slice(0, start) + text + exprInput.slice(end);
    setExprInput(next);
    requestAnimationFrame(() => {
      const pos = Math.max(0, start + text.length - cursorBack);
      el.focus();
      el.setSelectionRange(pos, pos);
    });
  };

  const handleBackspace = () => {
    const el = inputRef.current;
    if (!el) {
      setExprInput((p) => p.slice(0, -1));
      return;
    }
    const start = el.selectionStart ?? exprInput.length;
    const end = el.selectionEnd ?? exprInput.length;
    if (start === 0 && end === 0) return;
    if (start !== end) {
      setExprInput(exprInput.slice(0, start) + exprInput.slice(end));
      requestAnimationFrame(() => {
        el.focus();
        el.setSelectionRange(start, start);
      });
    } else {
      setExprInput(exprInput.slice(0, start - 1) + exprInput.slice(start));
      requestAnimationFrame(() => {
        el.focus();
        el.setSelectionRange(start - 1, start - 1);
      });
    }
  };

  const handleMoveCursor = (delta: number) => {
    const el = inputRef.current;
    if (!el) return;
    const pos = Math.max(0, Math.min(exprInput.length, (el.selectionStart ?? exprInput.length) + delta));
    el.focus();
    el.setSelectionRange(pos, pos);
  };

  const handleToolSelect = (tool: ToolId) => {
    if (tool === 'slider') {
      const name = getNextObjectName(objects, 'slider');
      const slider: SliderObject = {
        id: nextId('slider'),
        name,
        rawInput: `${name} = 1`,
        color: pickColor(objects),
        visible: true,
        labelMode: 'name',
        lineWidth: 2,
        lineStyle: 'solid',
        opacity: 1,
        dependencies: [],
        kind: 'slider',
        value: 1,
        min: -5,
        max: 5,
        step: 0.1,
        playing: false,
        speed: 1,
        oscillate: true,
      };
      commitObjects([...objects, slider], true);
      setDrawerTab('algebra');
      if (sheetSnap === 'peek') setSheetSnap('half');
      showToast(`슬라이더 ${name}가 추가되었습니다.`);
      return;
    }
    setActiveTool(tool);
    if (viewMode !== '2d') setViewMode('2d');
  };

  const handleTogglePinTool = (id: ToolId) => {
    setSettings((prev) => {
      const exists = prev.pinnedTools.includes(id);
      const next = exists
        ? prev.pinnedTools.filter((t) => t !== id)
        : [...prev.pinnedTools, id];
      return { ...prev, pinnedTools: next };
    });
  };

  const handleDeleteObject = (id: string) => {
    const toRemove = new Set<string>([id]);
    let added = true;
    while (added) {
      added = false;
      for (const o of objects) {
        if (!toRemove.has(o.id) && o.dependencies.some((d) => toRemove.has(d))) {
          toRemove.add(o.id);
          added = true;
        }
      }
    }
    commitObjects(
      objects.filter((o) => !toRemove.has(o.id)),
      true,
    );
  };

  const handleLoadPreset = (preset: PresetItem) => {
    const objs = buildPresetObjects(preset.commands);
    commitObjects(objs, true);
    setViewMode(preset.targetView);
    setViewport2D(DEFAULT_VP2D);
    setViewport3D(DEFAULT_VP3D);
    showToast(`"${preset.title}" 프리셋을 불러왔습니다.`);
  };

  const handleExportPNG = () => {
    const canvas = document.querySelector(
      '.canvas2d-surface, .canvas3d-surface canvas',
    ) as HTMLCanvasElement | null;
    if (!canvas) {
      showToast('2D 또는 3D 그래프 화면에서 PNG 내보내기가 가능합니다.');
      return;
    }
    const url = canvas.toDataURL('image/png');
    const a = document.createElement('a');
    a.href = url;
    a.download = `geopocket-${Date.now()}.png`;
    a.click();
    showToast('PNG 이미지로 저장했습니다.');
  };

  const handleExportJSON = () => {
    const payload = {
      version: 1,
      name: 'GeoPocket Project',
      updatedAt: Date.now(),
      objects,
      casRows,
      spreadsheet,
      probability,
      viewport2D,
      viewport3D,
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `geopocket-project.json`;
    a.click();
    URL.revokeObjectURL(url);
    showToast('프로젝트 JSON 파일을 저장했습니다.');
  };

  const handleImportJSON = (file: File) => {
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const data = JSON.parse(String(reader.result));
        if (Array.isArray(data.objects)) commitObjects(data.objects, true);
        if (Array.isArray(data.casRows)) setCasRows(data.casRows);
        if (data.spreadsheet) setSpreadsheet(data.spreadsheet);
        if (data.probability) setProbability(data.probability);
        if (data.viewport2D) setViewport2D(data.viewport2D);
        if (data.viewport3D) setViewport3D(data.viewport3D);
        showToast('프로젝트를 불러왔습니다.');
      } catch {
        showToast('올바른 프로젝트 JSON 파일이 아닙니다.');
      }
    };
    reader.readAsText(file);
  };

  const buildUpdatedWithDataPts = (pts: Vec2[], label: string): MathObject[] => {
    const existingList = objects.find((o) => o.name === 'DataPts');
    const nextList: PointListObject = {
      id: existingList?.id || nextId('pts'),
      name: 'DataPts',
      rawInput: label,
      color: '#ec4899',
      visible: true,
      labelMode: 'name',
      lineWidth: 2,
      lineStyle: 'solid',
      opacity: 1,
      dependencies: [],
      kind: 'pointList',
      points: pts,
      connected: false,
    };
    return [...objects.filter((o) => o.id !== nextList.id), nextList];
  };

  const handlePlotSpreadsheetPoints = (pts: Vec2[], label: string) => {
    commitObjects(buildUpdatedWithDataPts(pts, label), true);
    showToast(`점 ${pts.length}개를 2D 그래프에 추가했습니다.`);
  };

  const handlePlotSpreadsheetRegression = (
    pts: Vec2[],
    ptsLabel: string,
    expr: string,
    regLabel: string,
  ) => {
    const withPts = buildUpdatedWithDataPts(pts, ptsLabel);
    const parsed = parseInputToObjects(expr, withPts, settings.lineWidth, settings.pointSize);
    if (parsed.created.length > 0) {
      commitObjects([...withPts, ...parsed.created], true);
      setViewMode('2d');
      showToast(regLabel);
    } else {
      commitObjects(withPts, true);
    }
  };

  const handlePlotExpressionFromChild = (expr: string) => {
    const parsed = parseInputToObjects(expr, objects, settings.lineWidth, settings.pointSize);
    if (parsed.created.length > 0) {
      commitObjects([...objects, ...parsed.created], true);
      setViewMode('2d');
      showToast('그래프에 추가했습니다.');
    }
  };

  const showCanvasStage = viewMode === '2d' || viewMode === '3d';

  const onSheetHandlePointerDown = (e: React.PointerEvent) => {
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    sheetDragRef.current = { startY: e.clientY, startSnap: sheetSnap };
  };

  const onSheetHandlePointerUp = (e: React.PointerEvent) => {
    if (!sheetDragRef.current) return;
    const dy = e.clientY - sheetDragRef.current.startY;
    const order: SheetSnap[] = ['peek', 'half', 'full'];
    const idx = order.indexOf(sheetDragRef.current.startSnap);
    if (dy < -40) setSheetSnap(order[Math.min(2, idx + 1)]);
    else if (dy > 40) setSheetSnap(order[Math.max(0, idx - 1)]);
    else {
      // Tap cycles peek <-> half
      setSheetSnap(sheetSnap === 'peek' ? 'half' : 'peek');
    }
    sheetDragRef.current = null;
  };

  return (
    <div
      className={`app-shell ${keypadOpen ? 'keypad-open' : ''} hand-${settings.handedness}`}
      data-sheet={sheetSnap}
    >
      {/* Top Compact Floating Header */}
      <header className="top-bar">
        <nav className="mode-switcher" aria-label="작업 모드">
          {(
            [
              { id: '2d', label: '2D', icon: <FunctionSquare size={15} /> },
              { id: '3d', label: '3D', icon: <Box size={15} /> },
              { id: 'cas', label: 'CAS', icon: <Calculator size={15} /> },
              { id: 'probability', label: '확률', icon: <Sigma size={15} /> },
              { id: 'spreadsheet', label: '표', icon: <Table2 size={15} /> },
            ] as Array<{ id: ViewMode; label: string; icon: React.ReactNode }>
          ).map((m) => (
            <button
              key={m.id}
              type="button"
              className={`mode-btn ${viewMode === m.id ? 'active' : ''}`}
              aria-pressed={viewMode === m.id}
              onClick={() => setViewMode(m.id)}
            >
              {m.icon}
              <span>{m.label}</span>
            </button>
          ))}
        </nav>

        <div className="top-actions">
          <button
            type="button"
            className="top-icon-btn"
            onClick={handleUndo}
            disabled={historyState.index <= 0}
            aria-label="실행 취소"
            title="실행 취소"
          >
            <Undo2 size={17} />
          </button>
          <button
            type="button"
            className="top-icon-btn"
            onClick={handleRedo}
            disabled={historyState.index >= historyState.entries.length - 1}
            aria-label="다시 실행"
            title="다시 실행"
          >
            <Redo2 size={17} />
          </button>
          <button
            type="button"
            className="top-icon-btn accent"
            onClick={() => setSettingsOpen(true)}
            aria-label="설정 및 커스텀"
            title="커스텀 · 프리셋 · 저장"
          >
            <Settings size={17} />
          </button>
        </div>
      </header>

      {/* Main Workspace Area */}
      <div className="workspace-body">
        {/* Left/Bottom Drawer on 2D & 3D */}
        {showCanvasStage && (
          <aside className={`side-sheet snap-${sheetSnap}`}>
            {/* Mobile Drag Handle */}
            <div
              className="sheet-handle-bar"
              onPointerDown={onSheetHandlePointerDown}
              onPointerUp={onSheetHandlePointerUp}
            >
              <span className="sheet-pill" />
              <div className="sheet-sub-tabs" onPointerDown={(e) => e.stopPropagation()}>
                <button
                  type="button"
                  className={`sub-tab ${drawerTab === 'algebra' ? 'active' : ''}`}
                  onClick={() => {
                    setDrawerTab('algebra');
                    if (sheetSnap === 'peek') setSheetSnap('half');
                  }}
                >
                  대수 ({objects.length})
                </button>
                <button
                  type="button"
                  className={`sub-tab ${drawerTab === 'tools' ? 'active' : ''}`}
                  onClick={() => {
                    setDrawerTab('tools');
                    if (sheetSnap === 'peek') setSheetSnap('half');
                  }}
                >
                  도구
                </button>
              </div>
              <button
                type="button"
                className="sheet-snap-btn"
                onPointerDown={(e) => e.stopPropagation()}
                onClick={() =>
                  setSheetSnap((s) => (s === 'peek' ? 'half' : s === 'half' ? 'full' : 'peek'))
                }
                aria-label="창 크기 조절"
              >
                {sheetSnap === 'full' ? <ChevronDown size={17} /> : <ChevronUp size={17} />}
              </button>
            </div>

            {/* Sheet Content (Algebra or Tools) */}
            <div className="sheet-content">
              {drawerTab === 'algebra' ? (
                <AlgebraList
                  objects={objects}
                  settings={settings}
                  selectedIds={selectedIds}
                  onSelect={(id) => setSelectedIds(new Set([id]))}
                  onToggleVisible={(id) =>
                    commitObjects(
                      objects.map((o) => (o.id === id ? { ...o, visible: !o.visible } : o)),
                      false,
                    )
                  }
                  onUpdateObject={(id, patch) => {
                    const updated = objects.map((o) =>
                      o.id === id ? ({ ...o, ...patch } as MathObject) : o,
                    );
                    commitObjects(updated, false);
                  }}
                  onDeleteObject={handleDeleteObject}
                  onRunQuickCommand={(cmd) => submitExpression(cmd)}
                  onEditRaw={(obj) => {
                    setExprInput(obj.rawInput);
                    setKeypadOpen(true);
                    inputRef.current?.focus();
                  }}
                />
              ) : (
                <ToolPalette
                  activeTool={activeTool}
                  pinnedTools={settings.pinnedTools}
                  onSelectTool={handleToolSelect}
                  onTogglePin={handleTogglePinTool}
                />
              )}
            </div>
          </aside>
        )}

        {/* Primary Canvas / Active View */}
        <main className="main-stage">
          {viewMode === '2d' && (
            <div className="stage-relative">
              <Canvas2D
                objects={objects}
                viewport={viewport2D}
                settings={settings}
                activeTool={activeTool}
                selectedIds={selectedIds}
                onChangeViewport={setViewport2D}
                onChangeObjects={commitObjects}
                onSelectIds={setSelectedIds}
                onRequestRadiusPrompt={(pt) => {
                  setRadiusModalCenter(pt);
                  setRadiusDraft('3');
                }}
              />

              {/* Floating Thumb-Zone Quick Tool Rail */}
              <div className="thumb-tool-rail">
                {settings.pinnedTools.map((tid) => {
                  const tool = ALL_TOOLS.find((t) => t.id === tid);
                  if (!tool) return null;
                  return (
                    <button
                      key={tid}
                      type="button"
                      className={`rail-btn ${activeTool === tid ? 'active' : ''}`}
                      onClick={() => handleToolSelect(tid)}
                      title={tool.label}
                      aria-label={tool.label}
                    >
                      {tool.icon}
                    </button>
                  );
                })}
                <button
                  type="button"
                  className="rail-btn more"
                  onClick={() => {
                    setDrawerTab('tools');
                    if (sheetSnap === 'peek') setSheetSnap('half');
                  }}
                  title="모든 작도 도구"
                  aria-label="모든 작도 도구"
                >
                  <LayoutGrid size={18} />
                </button>
              </div>

              {/* Floating Zoom / Grid / Home controls */}
              <div className="canvas-zoom-rail">
                <button
                  type="button"
                  className="rail-btn"
                  onClick={() =>
                    setViewport2D((v) => ({ ...v, scale: Math.min(800, v.scale * 1.25) }))
                  }
                  aria-label="확대"
                >
                  <ZoomIn size={17} />
                </button>
                <button
                  type="button"
                  className="rail-btn"
                  onClick={() =>
                    setViewport2D((v) => ({ ...v, scale: Math.max(8, v.scale / 1.25) }))
                  }
                  aria-label="축소"
                >
                  <ZoomOut size={17} />
                </button>
                <button
                  type="button"
                  className="rail-btn"
                  onClick={() => setViewport2D(DEFAULT_VP2D)}
                  aria-label="원점 및 1:1 보기"
                >
                  <Home size={17} />
                </button>
                <button
                  type="button"
                  className={`rail-btn ${settings.gridMode !== 'none' ? 'active-subtle' : ''}`}
                  onClick={() =>
                    setSettings((s) => ({
                      ...s,
                      gridMode:
                        s.gridMode === 'majorMinor'
                          ? 'polar'
                          : s.gridMode === 'polar'
                            ? 'none'
                            : 'majorMinor',
                    }))
                  }
                  title="격자 모드 전환"
                  aria-label="격자 모드 전환"
                >
                  <Grid size={17} />
                </button>
                <button
                  type="button"
                  className="rail-btn"
                  onClick={() => handleToolSelect('slider')}
                  title="슬라이더 추가"
                  aria-label="슬라이더 추가"
                >
                  <SlidersHorizontal size={17} />
                </button>
              </div>
            </div>
          )}

          {viewMode === '3d' && (
            <Canvas3D
              objects={objects}
              viewport={viewport3D}
              settings={settings}
              onChangeViewport={setViewport3D}
              onQuickAdd3D={(expr) => submitExpression(expr)}
            />
          )}

          {viewMode === 'cas' && (
            <CASView
              rows={casRows}
              objects={objects}
              onChangeRows={setCasRows}
              onPlotExpr={handlePlotExpressionFromChild}
              onRequestInputFocus={(prefill) => {
                setExprInput(prefill);
                setKeypadOpen(true);
                inputRef.current?.focus();
              }}
            />
          )}

          {viewMode === 'probability' && (
            <ProbabilityView state={probability} onChange={setProbability} />
          )}

          {viewMode === 'spreadsheet' && (
            <SpreadsheetView
              data={spreadsheet}
              onChange={setSpreadsheet}
              onPlotPoints={handlePlotSpreadsheetPoints}
              onPlotRegression={handlePlotSpreadsheetRegression}
            />
          )}
        </main>
      </div>

      {/* Expression / Command Dock (visible on 2D, 3D, CAS) */}
      {(viewMode === '2d' || viewMode === '3d' || viewMode === 'cas') && (
        <footer className="input-dock">
          {inputError && <div className="input-error-pill">{inputError}</div>}
          <div className="input-bar-row">
            <button
              type="button"
              className={`keypad-toggle-btn ${keypadOpen ? 'active' : ''}`}
              onClick={() => setKeypadOpen((o) => !o)}
              aria-label="수식 키패드 열기/닫기"
            >
              <Plus size={18} />
            </button>

            <input
              ref={inputRef}
              type="text"
              className="expr-input mono"
              inputMode={osKeyboardMode ? 'text' : 'none'}
              placeholder={
                viewMode === 'cas'
                  ? 'CAS 입력: Derivative(x^3), Solve(x^2-4=0, x)...'
                  : viewMode === '3d'
                    ? '3D 입력: z = sin(x)*cos(y), Sphere((0,0,0), 2)...'
                    : '입력: y = x^2 - 2, A = (1, 3), Circle(A, 2), Integral(...)'
              }
              value={exprInput}
              onFocus={() => setKeypadOpen(true)}
              onChange={(e) => {
                setExprInput(e.target.value);
                if (inputError) setInputError(null);
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  submitExpression();
                }
              }}
            />

            <button
              type="button"
              className="expr-submit-btn"
              onClick={() => submitExpression()}
            >
              실행
            </button>
          </div>

          {keypadOpen && (
            <MathKeypad
              customKeys={settings.customKeypad}
              osKeyboardMode={osKeyboardMode}
              onToggleOsKeyboard={() => {
                setOsKeyboardMode((m) => !m);
                requestAnimationFrame(() => inputRef.current?.focus());
              }}
              onInsert={insertAtCursor}
              onBackspace={handleBackspace}
              onMoveCursor={handleMoveCursor}
              onSubmit={() => submitExpression()}
              onClose={() => setKeypadOpen(false)}
              onUpdateCustomKeys={(keys) =>
                setSettings((s) => ({ ...s, customKeypad: keys }))
              }
            />
          )}
        </footer>
      )}

      {/* Circle Center+Radius Prompt */}
      {radiusModalCenter && (
        <div className="modal-backdrop" onClick={() => setRadiusModalCenter(null)}>
          <div
            className="small-dialog"
            role="dialog"
            aria-modal="true"
            aria-label="반지름 입력"
            onClick={(e) => e.stopPropagation()}
          >
            <h3>원 (중심 {radiusModalCenter.name})</h3>
            <p className="field-label">반지름 r 또는 수식(슬라이더 이름 가능)을 입력하세요</p>
            <input
              type="text"
              className="ui-input mono"
              value={radiusDraft}
              autoFocus
              onChange={(e) => setRadiusDraft(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  submitExpression(`Circle(${radiusModalCenter.name}, ${radiusDraft || '2'})`);
                  setRadiusModalCenter(null);
                }
              }}
            />
            <div className="dialog-actions">
              <button
                type="button"
                className="secondary-pill-btn"
                onClick={() => setRadiusModalCenter(null)}
              >
                취소
              </button>
              <button
                type="button"
                className="primary-pill-btn"
                onClick={() => {
                  submitExpression(`Circle(${radiusModalCenter.name}, ${radiusDraft || '2'})`);
                  setRadiusModalCenter(null);
                }}
              >
                원 그리기
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Settings & Customization Modal */}
      <SettingsModal
        open={settingsOpen}
        settings={settings}
        onUpdateSettings={(patch) => setSettings((s) => ({ ...s, ...patch }))}
        onResetSettings={() => setSettings(DEFAULT_SETTINGS)}
        onLoadPreset={handleLoadPreset}
        onExportJSON={handleExportJSON}
        onImportJSON={handleImportJSON}
        onExportPNG={handleExportPNG}
        onClose={() => setSettingsOpen(false)}
      />

      {toastMsg && (
        <div className="toast-pill" role="status">
          {toastMsg}
        </div>
      )}
    </div>
  );
}

export default App;

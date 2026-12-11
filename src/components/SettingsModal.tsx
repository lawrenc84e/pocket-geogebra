import React, { useRef } from 'react';
import {
  Camera,
  Download,
  FolderOpen,
  RotateCcw,
  Sparkles,
  X,
} from 'lucide-react';
import {
  AngleUnit,
  AppSettings,
  GridMode,
  Handedness,
  SnapMode,
  ThemeMode,
} from '../types/math';
import { PRESETS, PresetItem } from '../data/presets';

interface SettingsModalProps {
  open: boolean;
  settings: AppSettings;
  onUpdateSettings: (patch: Partial<AppSettings>) => void;
  onResetSettings: () => void;
  onLoadPreset: (preset: PresetItem) => void;
  onExportJSON: () => void;
  onImportJSON: (file: File) => void;
  onExportPNG: () => void;
  onClose: () => void;
}

const ACCENTS = ['#2563eb', '#3b82f6', '#0ea5e9', '#10b981', '#f59e0b', '#ec4899', '#8b5cf6'];

export const SettingsModal: React.FC<SettingsModalProps> = ({
  open,
  settings,
  onUpdateSettings,
  onResetSettings,
  onLoadPreset,
  onExportJSON,
  onImportJSON,
  onExportPNG,
  onClose,
}) => {
  const fileRef = useRef<HTMLInputElement | null>(null);
  if (!open) return null;

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div
        className="modal-sheet"
        role="dialog"
        aria-modal="true"
        aria-label="내 전용 커스텀 및 프로젝트 설정"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="modal-header">
          <h2>내 전용 커스텀 · 프로젝트</h2>
          <button type="button" className="icon-btn-sm" onClick={onClose} aria-label="닫기">
            <X size={18} />
          </button>
        </div>

        <div className="modal-body">
          {/* Presets */}
          <section className="settings-section">
            <div className="section-heading">
              <Sparkles size={15} />
              <span>예제 템플릿 바로 열기</span>
            </div>
            <div className="preset-grid">
              {PRESETS.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  className="preset-card"
                  onClick={() => {
                    onLoadPreset(p);
                    onClose();
                  }}
                >
                  <div className="preset-title">{p.title}</div>
                  <div className="preset-desc">{p.description}</div>
                </button>
              ))}
            </div>
          </section>

          {/* Theme & Appearance */}
          <section className="settings-section">
            <div className="section-heading">테마 & 화면 스타일</div>
            <div className="seg-row">
              {(
                [
                  { id: 'light', label: '라이트' },
                  { id: 'dark', label: '다크' },
                  { id: 'oled', label: 'OLED 블랙' },
                  { id: 'blueprint', label: '청사진' },
                ] as Array<{ id: ThemeMode; label: string }>
              ).map((t) => (
                <button
                  key={t.id}
                  type="button"
                  className={`seg-btn ${settings.theme === t.id ? 'active' : ''}`}
                  onClick={() => onUpdateSettings({ theme: t.id })}
                >
                  {t.label}
                </button>
              ))}
            </div>

            <div className="accent-row">
              <span className="field-label">강조 색상</span>
              <div className="color-swatches">
                {ACCENTS.map((c) => (
                  <button
                    key={c}
                    type="button"
                    className={`color-swatch ${settings.accentColor === c ? 'active' : ''}`}
                    style={{ backgroundColor: c }}
                    onClick={() => onUpdateSettings({ accentColor: c })}
                  />
                ))}
              </div>
            </div>
          </section>

          {/* Mobile Touch & Ergonomics */}
          <section className="settings-section">
            <div className="section-heading">모바일 터치 & 한 손 조작</div>

            <label className="switch-row">
              <div>
                <div className="switch-title">손가락 가림 방지 확대 돋보기 (Loupe)</div>
                <div className="switch-sub">터치 시 손가락 위쪽에 2.4배 확대 렌즈 표시</div>
              </div>
              <input
                type="checkbox"
                checked={settings.loupeEnabled}
                onChange={(e) => onUpdateSettings({ loupeEnabled: e.target.checked })}
              />
            </label>

            {settings.loupeEnabled && (
              <div className="slider-setting-row">
                <span className="field-label">돋보기 띄움 높이 ({settings.loupeOffsetPx}px)</span>
                <input
                  type="range"
                  min={52}
                  max={130}
                  step={4}
                  value={settings.loupeOffsetPx}
                  onChange={(e) => onUpdateSettings({ loupeOffsetPx: Number(e.target.value) })}
                />
              </div>
            )}

            <div className="split-setting">
              <span className="field-label">빠른 툴바 위치</span>
              <div className="seg-row">
                {(
                  [
                    { id: 'right', label: '오른손잡이 (우측)' },
                    { id: 'left', label: '왼손잡이 (좌측)' },
                  ] as Array<{ id: Handedness; label: string }>
                ).map((h) => (
                  <button
                    key={h.id}
                    type="button"
                    className={`seg-btn ${settings.handedness === h.id ? 'active' : ''}`}
                    onClick={() => onUpdateSettings({ handedness: h.id })}
                  >
                    {h.label}
                  </button>
                ))}
              </div>
            </div>
          </section>

          {/* Grid, Snapping & Math Units */}
          <section className="settings-section">
            <div className="section-heading">좌표축 · 스냅 · 단위</div>

            <div className="seg-row">
              {(
                [
                  { id: 'majorMinor', label: '대·소 격자' },
                  { id: 'major', label: '주 격자' },
                  { id: 'polar', label: '극좌표' },
                  { id: 'none', label: '격자 끔' },
                ] as Array<{ id: GridMode; label: string }>
              ).map((g) => (
                <button
                  key={g.id}
                  type="button"
                  className={`seg-btn ${settings.gridMode === g.id ? 'active' : ''}`}
                  onClick={() => onUpdateSettings({ gridMode: g.id })}
                >
                  {g.label}
                </button>
              ))}
            </div>

            <div className="seg-row">
              {(
                [
                  { id: 'auto', label: '자동 자석 스냅' },
                  { id: 'grid', label: '격자 고정' },
                  { id: 'off', label: '스냅 없음' },
                ] as Array<{ id: SnapMode; label: string }>
              ).map((s) => (
                <button
                  key={s.id}
                  type="button"
                  className={`seg-btn ${settings.snapMode === s.id ? 'active' : ''}`}
                  onClick={() => onUpdateSettings({ snapMode: s.id })}
                >
                  {s.label}
                </button>
              ))}
            </div>

            <div className="two-col-row">
              <div className="split-setting">
                <span className="field-label">각도 단위</span>
                <div className="seg-row">
                  {(
                    [
                      { id: 'rad', label: '라디안(rad)' },
                      { id: 'deg', label: '도(°)' },
                    ] as Array<{ id: AngleUnit; label: string }>
                  ).map((a) => (
                    <button
                      key={a.id}
                      type="button"
                      className={`seg-btn ${settings.angleUnit === a.id ? 'active' : ''}`}
                      onClick={() => onUpdateSettings({ angleUnit: a.id })}
                    >
                      {a.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="split-setting">
                <span className="field-label">소수 자릿수 ({settings.decimalPlaces})</span>
                <input
                  type="range"
                  min={1}
                  max={5}
                  step={1}
                  value={settings.decimalPlaces}
                  onChange={(e) => onUpdateSettings({ decimalPlaces: Number(e.target.value) })}
                />
              </div>
            </div>
          </section>

          {/* Save / Export */}
          <section className="settings-section">
            <div className="section-heading">내보내기 & 백업</div>
            <div className="export-actions-row">
              <button type="button" className="secondary-pill-btn" onClick={onExportPNG}>
                <Camera size={15} />
                <span>PNG 이미지</span>
              </button>
              <button type="button" className="secondary-pill-btn" onClick={onExportJSON}>
                <Download size={15} />
                <span>프로젝트 저장 (.json)</span>
              </button>
              <button
                type="button"
                className="secondary-pill-btn"
                onClick={() => fileRef.current?.click()}
              >
                <FolderOpen size={15} />
                <span>불러오기</span>
              </button>
              <input
                ref={fileRef}
                type="file"
                accept=".json,application/json"
                style={{ display: 'none' }}
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (file) {
                    onImportJSON(file);
                    onClose();
                  }
                  e.target.value = '';
                }}
              />
            </div>

            <button
              type="button"
              className="reset-link-btn"
              onClick={() => {
                onResetSettings();
              }}
            >
              <RotateCcw size={14} />
              <span>설정 기본값으로 초기화</span>
            </button>
          </section>
        </div>
      </div>
    </div>
  );
};

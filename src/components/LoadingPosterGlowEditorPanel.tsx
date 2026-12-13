import React from 'react';
import {
  formatLoadingPosterGlowSettingsForCopy,
  LOADING_POSTER_GLOW_LIMITS,
  type LoadingPosterGlowInteractionPreview,
  type LoadingPosterGlowNumericKey,
  type LoadingPosterGlowSettings,
} from '../lib/loadingPosterGlowSettings';

type LoadingPosterGlowEditorPanelProps = {
  settings: LoadingPosterGlowSettings;
  onToggleEnabled: (enabled: boolean) => void;
  onNumeric: (key: LoadingPosterGlowNumericKey, value: number) => void;
  onPreview: (preview: LoadingPosterGlowInteractionPreview) => void;
  onReset: () => void;
  onEnterLibrary?: () => void;
};

/**
 * Loading 海报发光调参（`libraryLoadingDebug` 模式下叠在现有壳层上，不新建路由）。
 *
 * @param props 发光参数与回调
 */
export function LoadingPosterGlowEditorPanel({
  settings,
  onToggleEnabled,
  onNumeric,
  onPreview,
  onReset,
  onEnterLibrary,
}: LoadingPosterGlowEditorPanelProps) {
  const numericKeys = Object.keys(LOADING_POSTER_GLOW_LIMITS) as LoadingPosterGlowNumericKey[];

  return (
    <div
      className="pointer-events-auto fixed bottom-4 right-4 z-[200] w-[min(100vw-2rem,320px)] rounded-xl border border-white/10 bg-[#121212]/95 p-3 text-[11px] text-white shadow-2xl backdrop-blur-md"
      data-testid="loading-poster-glow-editor"
    >
      <div className="mb-2 flex items-center justify-between gap-2">
        <span className="font-bold tracking-wide text-white/70">Loading glow</span>
        <label className="flex cursor-pointer items-center gap-1.5 text-white/60">
          <input
            type="checkbox"
            checked={settings.glowEnabled}
            onChange={(e) => onToggleEnabled(e.target.checked)}
          />
          On
        </label>
      </div>
      {numericKeys.map((key) => {
        const { min, max, step } = LOADING_POSTER_GLOW_LIMITS[key];
        const value = settings[key];
        return (
          <label key={key} className="mb-2 flex items-center gap-2">
            <span className="w-24 shrink-0 capitalize text-white/50">{key}</span>
            <input
              type="range"
              min={min}
              max={max}
              step={step}
              value={value}
              className="min-w-0 flex-1"
              onChange={(e) => onNumeric(key, Number(e.target.value))}
            />
            <span className="w-10 tabular-nums text-right text-white/80">{value}</span>
          </label>
        );
      })}
      <div className="mt-2 flex flex-wrap gap-2">
        <button
          type="button"
          className="rounded-md bg-white/10 px-2 py-1 text-white/80 hover:bg-white/15"
          onClick={() => onPreview('resting')}
        >
          Preview rest
        </button>
        <button
          type="button"
          className="rounded-md bg-white/10 px-2 py-1 text-white/80 hover:bg-white/15"
          onClick={() => onPreview('hover')}
        >
          Preview hover
        </button>
        <button
          type="button"
          className="rounded-md bg-white/10 px-2 py-1 text-white/80 hover:bg-white/15"
          onClick={onReset}
        >
          Reset
        </button>
        <button
          type="button"
          className="rounded-md bg-white/10 px-2 py-1 text-white/80 hover:bg-white/15"
          onClick={() => {
            void navigator.clipboard?.writeText(formatLoadingPosterGlowSettingsForCopy(settings));
          }}
        >
          Copy JSON
        </button>
        {onEnterLibrary ? (
          <button
            type="button"
            className="rounded-md bg-white/15 px-2 py-1 font-semibold text-white hover:bg-white/20"
            onClick={onEnterLibrary}
          >
            Enter library
          </button>
        ) : null}
      </div>
    </div>
  );
}
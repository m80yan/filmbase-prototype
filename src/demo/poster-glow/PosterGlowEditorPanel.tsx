import { useState } from 'react';
import {
  formatPosterGlowSettingsForCopy,
  POSTER_GLOW_LIMITS,
  type PosterGlowSettings,
} from './posterGlowDefaults';
import type { ScrollPerformanceResult } from './runScrollPerformanceProbe';

type NumericKey = 'intensity' | 'hoverIntensity' | 'distance' | 'scale' | 'saturate';

type PosterGlowEditorPanelProps = {
  settings: PosterGlowSettings;
  setNumeric: (key: NumericKey, value: number) => void;
  updateField: <K extends keyof PosterGlowSettings>(key: K, value: PosterGlowSettings[K]) => void;
  onReset: () => void;
  glowEnabled: boolean;
  onGlowEnabledChange: (enabled: boolean) => void;
  perfResults: ScrollPerformanceResult[] | null;
  perfRunning: boolean;
  onRunPerf: () => void;
};

/**
 * 滑杆 + 数字输入的单项控件。
 */
function GlowNumericControl({
  label,
  hint,
  field,
  value,
  onChange,
}: {
  label: string;
  hint?: string;
  field: NumericKey;
  value: number;
  onChange: (key: NumericKey, value: number) => void;
}) {
  const limits = POSTER_GLOW_LIMITS[field];
  const step = limits.step;
  const displayDecimals = step < 1 ? 2 : 0;

  return (
    <label className="block space-y-1 text-xs">
      <span className="flex items-baseline justify-between gap-2">
        <span className="font-medium">{label}</span>
        {hint ? <span className="text-[10px] text-[var(--demo-muted)]">{hint}</span> : null}
      </span>
      <div className="flex items-center gap-2">
        <input
          type="range"
          min={limits.min}
          max={limits.max}
          step={limits.step}
          value={value}
          onChange={(e) => onChange(field, Number(e.target.value))}
        />
        <input
          className="w-16 rounded border border-[var(--demo-border)] bg-transparent px-1 py-0.5 text-right text-xs"
          type="number"
          min={limits.min}
          max={limits.max}
          step={limits.step}
          value={value.toFixed(displayDecimals)}
          onChange={(e) => onChange(field, Number(e.target.value))}
        />
      </div>
    </label>
  );
}

function PanelContent({
  settings,
  setNumeric,
  updateField,
  onReset,
  glowEnabled,
  onGlowEnabledChange,
  perfResults,
  perfRunning,
  onRunPerf,
}: PosterGlowEditorPanelProps) {
  const [copyHint, setCopyHint] = useState<string | null>(null);

  const handleCopy = async () => {
    const text = formatPosterGlowSettingsForCopy(settings);
    try {
      await navigator.clipboard.writeText(text);
      setCopyHint('已复制 JSON');
    } catch {
      setCopyHint(text);
    }
    setTimeout(() => setCopyHint(null), 2500);
  };

  return (
    <div className="space-y-4 p-4 text-sm">
      <label className="flex items-center gap-2 text-xs font-medium">
        <input
          type="checkbox"
          checked={glowEnabled}
          onChange={(e) => onGlowEnabledChange(e.target.checked)}
        />
        开启后层发光（对比性能时可关闭）
      </label>

      <GlowNumericControl
        label="常驻强度 intensity"
        hint="opacity"
        field="intensity"
        value={settings.intensity}
        onChange={setNumeric}
      />
      <GlowNumericControl
        label="Hover / Focus 强度"
        field="hoverIntensity"
        value={settings.hoverIntensity}
        onChange={setNumeric}
      />
      <GlowNumericControl
        label="发光距离 distance"
        hint="blur 半径"
        field="distance"
        value={settings.distance}
        onChange={setNumeric}
      />
      <GlowNumericControl label="扩散 scale" field="scale" value={settings.scale} onChange={setNumeric} />
      <GlowNumericControl
        label="饱和 saturate"
        hint="filter"
        field="saturate"
        value={settings.saturate}
        onChange={setNumeric}
      />

      <fieldset className="space-y-2 border-0 p-0">
        <legend className="text-xs font-medium">交互预览</legend>
        <label className="mr-3 text-xs">
          <input
            type="radio"
            name="interactionPreview"
            checked={settings.interactionPreview === 'resting'}
            onChange={() => updateField('interactionPreview', 'resting')}
          />{' '}
          常驻 resting
        </label>
        <label className="text-xs">
          <input
            type="radio"
            name="interactionPreview"
            checked={settings.interactionPreview === 'hover'}
            onChange={() => updateField('interactionPreview', 'hover')}
          />{' '}
          模拟 hover 全墙
        </label>
      </fieldset>

      <fieldset className="space-y-2 border-0 p-0">
        <legend className="text-xs font-medium">背景</legend>
        <label className="mr-3 text-xs">
          <input
            type="radio"
            name="bg"
            checked={settings.backgroundTheme === 'dark'}
            onChange={() => updateField('backgroundTheme', 'dark')}
          />{' '}
          深色
        </label>
        <label className="text-xs">
          <input
            type="radio"
            name="bg"
            checked={settings.backgroundTheme === 'light'}
            onChange={() => updateField('backgroundTheme', 'light')}
          />{' '}
          浅色
        </label>
      </fieldset>

      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          className="rounded-md bg-[#007aff] px-3 py-1.5 text-xs font-medium text-white"
          onClick={handleCopy}
        >
          复制参数
        </button>
        <button
          type="button"
          className="rounded-md border border-[var(--demo-border)] px-3 py-1.5 text-xs"
          onClick={onReset}
        >
          重置默认
        </button>
        <button
          type="button"
          className="rounded-md border border-[var(--demo-border)] px-3 py-1.5 text-xs"
          disabled={perfRunning}
          onClick={onRunPerf}
        >
          {perfRunning ? '滚动采样中…' : '滚动性能采样'}
        </button>
      </div>

      {copyHint ? (
        <pre className="max-h-24 overflow-auto rounded bg-black/20 p-2 text-[10px]">{copyHint}</pre>
      ) : null}

      {perfResults && perfResults.length > 0 ? (
        <div className="space-y-2 rounded border border-[var(--demo-border)] p-2 text-[11px] leading-relaxed">
          <div className="font-medium">性能结果</div>
          {perfResults.map((r) => (
            <div key={`perf-${String(r.glowEnabled)}`}>
              <span className="text-[var(--demo-muted)]">{r.glowEnabled ? '发光开' : '发光关'} — </span>
              avg {r.avgFps} fps · min {r.minFps} · long tasks {r.longTaskCount}（{r.longTaskTotalMs} ms）·{' '}
              img {r.imageNodeCount}
            </div>
          ))}
        </div>
      ) : null}
    </div>
  );
}

/**
 * Demo 专用编辑器：强度、距离、主题与性能探测。
 */
export function PosterGlowEditorPanel(props: PosterGlowEditorPanelProps) {
  const [mobileOpen, setMobileOpen] = useState(false);

  return (
    <>
      <aside className="poster-glow-editor hidden w-[300px] shrink-0 md:flex md:flex-col">
        <header className="border-b border-[var(--demo-border)] px-4 py-3">
          <h2 className="text-sm font-semibold">发光参数</h2>
          <p className="mt-1 text-[11px] text-[var(--demo-muted)]">仅 demo · 不写生产配置</p>
        </header>
        <div className="poster-glow-scroll-region min-h-0 flex-1">
          <PanelContent {...props} />
        </div>
      </aside>

      <div className="poster-glow-editor fixed bottom-0 left-0 right-0 z-20 border-t md:hidden">
        <button
          type="button"
          className="flex w-full items-center justify-between px-4 py-2 text-sm font-medium"
          onClick={() => setMobileOpen((o) => !o)}
          aria-expanded={mobileOpen}
        >
          发光参数
          <span className="text-[var(--demo-muted)]">{mobileOpen ? '收起' : '展开'}</span>
        </button>
        {mobileOpen ? <PanelContent {...props} /> : null}
      </div>
    </>
  );
}
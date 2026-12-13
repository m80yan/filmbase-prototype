import { useState, type ReactNode } from 'react';
import {
  formatPosterGlowSettingsForCopy,
  POSTER_GLOW_LIMITS,
  type PosterGlowSettings,
} from './settings';

type NumericKey = 'intensity' | 'hoverIntensity' | 'distance' | 'scale' | 'saturate';

type PosterGlowEditorPanelProps = {
  settings: PosterGlowSettings;
  setNumeric: (key: NumericKey, value: number) => void;
  updateField: <K extends keyof PosterGlowSettings>(key: K, value: PosterGlowSettings[K]) => void;
  onReset: () => void;
  onClose: () => void;
  layout: 'desktop' | 'mobile';
};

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
  const displayDecimals = limits.step < 1 ? 2 : 0;
  return (
    <label className="block space-y-1 text-xs">
      <span className="flex items-baseline justify-between gap-2">
        <span className="font-medium text-white/90">{label}</span>
        {hint ? <span className="text-[10px] text-white/40">{hint}</span> : null}
      </span>
      <div className="flex items-center gap-2">
        <input
          type="range"
          className="min-w-0 flex-1"
          min={limits.min}
          max={limits.max}
          step={limits.step}
          value={value}
          onChange={(e) => onChange(field, Number(e.target.value))}
        />
        <input
          className="w-16 rounded border border-white/15 bg-black/20 px-1 py-0.5 text-right text-xs text-white"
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

function PanelHeader({ onClose, closeLabel }: { onClose: () => void; closeLabel: string }) {
  return (
    <div className="flex items-center justify-between border-b border-white/10 px-4 py-2">
      <span className="text-sm font-semibold text-white">Poster Glow</span>
      <button type="button" className="text-xs text-white/50 hover:text-white" onClick={onClose}>
        {closeLabel}
      </button>
    </div>
  );
}

function PanelBody({
  settings,
  setNumeric,
  updateField,
  onReset,
  onClose,
  showMobileClose,
}: {
  settings: PosterGlowSettings;
  setNumeric: (key: NumericKey, value: number) => void;
  updateField: <K extends keyof PosterGlowSettings>(key: K, value: PosterGlowSettings[K]) => void;
  onReset: () => void;
  onClose: () => void;
  showMobileClose: boolean;
}) {
  const [copyHint, setCopyHint] = useState<string | null>(null);

  const handleCopy = async () => {
    const text = formatPosterGlowSettingsForCopy(settings);
    try {
      await navigator.clipboard.writeText(text);
      setCopyHint('已复制');
    } catch {
      setCopyHint(text);
    }
    setTimeout(() => setCopyHint(null), 2200);
  };

  return (
    <div className="space-y-3 p-4 text-sm">
      <label className="flex items-center gap-2 text-xs font-medium text-white/85">
        <input
          type="checkbox"
          checked={settings.enabled}
          onChange={(e) => updateField('enabled', e.target.checked)}
        />
        启用海报边缘发光
      </label>

      <GlowNumericControl
        label="常驻强度 intensity"
        hint="opacity"
        field="intensity"
        value={settings.intensity}
        onChange={setNumeric}
      />
      <GlowNumericControl
        label="Hover / Focus / Selected"
        field="hoverIntensity"
        value={settings.hoverIntensity}
        onChange={setNumeric}
      />
      <GlowNumericControl
        label="发光距离 distance"
        hint="blur"
        field="distance"
        value={settings.distance}
        onChange={setNumeric}
      />
      <GlowNumericControl label="扩散 scale" field="scale" value={settings.scale} onChange={setNumeric} />
      <GlowNumericControl
        label="饱和 saturate"
        field="saturate"
        value={settings.saturate}
        onChange={setNumeric}
      />

      <fieldset className="space-y-1 border-0 p-0">
        <legend className="text-xs font-medium text-white/70">常驻 / hover 预览</legend>
        <label className="mr-3 text-xs text-white/80">
          <input
            type="radio"
            name="glowPreview"
            checked={settings.interactionPreview === 'resting'}
            onChange={() => updateField('interactionPreview', 'resting')}
          />{' '}
          常驻
        </label>
        <label className="text-xs text-white/80">
          <input
            type="radio"
            name="glowPreview"
            checked={settings.interactionPreview === 'hover'}
            onChange={() => updateField('interactionPreview', 'hover')}
          />{' '}
          模拟 hover
        </label>
      </fieldset>

      <div className="flex flex-wrap gap-2 pt-1">
        <button
          type="button"
          className="rounded-md bg-[#007aff] px-3 py-1.5 text-xs font-medium text-white"
          onClick={handleCopy}
        >
          复制参数
        </button>
        <button
          type="button"
          className="rounded-md border border-white/20 px-3 py-1.5 text-xs text-white/90"
          onClick={onReset}
        >
          重置默认
        </button>
        {showMobileClose ? (
          <button
            type="button"
            className="rounded-md border border-white/20 px-3 py-1.5 text-xs text-white/90"
            onClick={onClose}
          >
            收起
          </button>
        ) : null}
      </div>
      {copyHint ? <p className="break-all text-[10px] text-white/50">{copyHint}</p> : null}
    </div>
  );
}

/**
 * 正式版发光编辑器：桌面下拉面板 / 移动底部面板。
 */
export function PosterGlowEditorPanel(props: PosterGlowEditorPanelProps) {
  const { layout, onClose } = props;
  const shell = (children: ReactNode, className: string) => (
    <div className={`filmbase-poster-glow-editor-panel ${className}`}>{children}</div>
  );

  if (layout === 'mobile') {
    return shell(
      <>
        <PanelHeader onClose={onClose} closeLabel="收起" />
        <PanelBody {...props} showMobileClose={false} />
      </>,
      'fixed bottom-0 left-0 right-0 z-[90] max-h-[70vh] overflow-y-auto rounded-t-xl border-b-0',
    );
  }

  return shell(
    <>
      <PanelHeader onClose={onClose} closeLabel="关闭" />
      <PanelBody {...props} showMobileClose={false} />
    </>,
    'absolute right-0 top-full z-[90] mt-2 w-[min(100vw-2rem,300px)] rounded-lg',
  );
}
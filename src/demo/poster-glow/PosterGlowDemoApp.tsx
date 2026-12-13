import { useCallback, useMemo, useRef, useState } from 'react';
import { DEMO_POSTER_SAMPLES } from './demoPosterSamples';
import { GlowingPosterCard } from './GlowingPosterCard';
import { PosterGlowEditorPanel } from './PosterGlowEditorPanel';
import { usePosterGlowSettings } from './usePosterGlowSettings';
import {
  runScrollPerformanceProbe,
  type ScrollPerformanceResult,
} from './runScrollPerformanceProbe';

/** 重复样本以拉长滚动区域，便于性能采样（仍使用同 URL 缓存）。 */
const GRID_SAMPLES = [...DEMO_POSTER_SAMPLES, ...DEMO_POSTER_SAMPLES];

/**
 * 隔离 demo 主页面：海报墙 + 编辑器 + 性能探测。
 */
export function PosterGlowDemoApp() {
  const { settings, cssVars, updateField, setNumeric, reset } = usePosterGlowSettings();
  const scrollRef = useRef<HTMLDivElement>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [glowEnabled, setGlowEnabled] = useState(true);
  const [perfResults, setPerfResults] = useState<ScrollPerformanceResult[] | null>(null);
  const [perfRunning, setPerfRunning] = useState(false);

  const rootStyle = useMemo(
    () => ({
      ...cssVars,
      background: 'var(--demo-bg)',
      color: 'var(--demo-text)',
    }),
    [cssVars],
  );

  const runPerf = useCallback(async () => {
    const root = scrollRef.current;
    if (!root || perfRunning) return;
    setPerfRunning(true);
    setPerfResults(null);
    try {
      const withGlow = await runScrollPerformanceProbe(root, true);
      setGlowEnabled(false);
      await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
      const withoutGlow = await runScrollPerformanceProbe(root, false);
      setGlowEnabled(true);
      setPerfResults([withGlow, withoutGlow]);
    } finally {
      setGlowEnabled(true);
      setPerfRunning(false);
    }
  }, [perfRunning]);

  return (
    <div
      className="poster-glow-demo-root flex min-h-screen flex-col md:flex-row"
      data-theme={settings.backgroundTheme}
      style={rootStyle}
      data-perf-intensity={settings.intensity}
      data-perf-distance={settings.distance}
    >
      <div className="flex min-h-0 min-w-0 flex-1 flex-col pb-20 md:pb-0">
        <header className="border-b border-[var(--demo-border)] px-4 py-3">
          <h1 className="text-base font-semibold tracking-tight">Poster Edge Glow · Demo</h1>
          <p className="mt-1 max-w-xl text-[11px] leading-relaxed text-[var(--demo-muted)]">
            方案 2：小海报模糊副本。默认弱常驻光，hover / focus / 选中增强。参考{' '}
            <a
              className="text-[#007aff] underline"
              href="https://gallery.mrwillcom.com/"
              target="_blank"
              rel="noreferrer"
            >
              gallery.mrwillcom.com
            </a>
          </p>
        </header>

        <div
          ref={scrollRef}
          className="poster-glow-scroll-region min-h-0 flex-1"
          data-scroll-probe-root
        >
          <div className="poster-glow-grid" role="list">
            {GRID_SAMPLES.map((sample, index) => (
              <div role="listitem" key={`${sample.id}-${index}`}>
                <GlowingPosterCard
                  sample={sample}
                  interactionPreview={settings.interactionPreview}
                  selected={selectedId === `${sample.id}-${index}`}
                  onSelect={() => setSelectedId(`${sample.id}-${index}`)}
                  glowEnabled={glowEnabled}
                />
              </div>
            ))}
          </div>
        </div>
      </div>

      <PosterGlowEditorPanel
        settings={settings}
        setNumeric={setNumeric}
        updateField={updateField}
        onReset={reset}
        glowEnabled={glowEnabled}
        onGlowEnabledChange={setGlowEnabled}
        perfResults={perfResults}
        perfRunning={perfRunning}
        onRunPerf={runPerf}
      />
    </div>
  );
}
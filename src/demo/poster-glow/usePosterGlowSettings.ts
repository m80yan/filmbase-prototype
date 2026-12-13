import { useCallback, useEffect, useMemo, useState, type CSSProperties } from 'react';
import {
  DEFAULT_POSTER_GLOW_SETTINGS,
  POSTER_GLOW_STORAGE_KEY,
  type PosterGlowSettings,
  clampStep,
  POSTER_GLOW_LIMITS,
} from './posterGlowDefaults';

/**
 * 从 localStorage 读取 demo 参数（失败时回退默认值）。
 */
function readStoredSettings(): PosterGlowSettings {
  try {
    const raw = localStorage.getItem(POSTER_GLOW_STORAGE_KEY);
    if (!raw) return DEFAULT_POSTER_GLOW_SETTINGS;
    const parsed = JSON.parse(raw) as Partial<PosterGlowSettings>;
    return {
      ...DEFAULT_POSTER_GLOW_SETTINGS,
      ...parsed,
    };
  } catch {
    return DEFAULT_POSTER_GLOW_SETTINGS;
  }
}

/**
 * Demo 发光参数状态：实时更新 + demo 专属 localStorage 持久化。
 */
export function usePosterGlowSettings() {
  const [settings, setSettings] = useState<PosterGlowSettings>(() => readStoredSettings());

  useEffect(() => {
    try {
      localStorage.setItem(POSTER_GLOW_STORAGE_KEY, JSON.stringify(settings));
    } catch {
      /* demo 存储失败可忽略 */
    }
  }, [settings]);

  const cssVars = useMemo(
    () =>
      ({
        '--glow-intensity': String(settings.intensity),
        '--glow-hover-intensity': String(settings.hoverIntensity),
        '--glow-distance': `${settings.distance}px`,
        '--glow-scale': String(settings.scale),
        '--glow-saturate': String(settings.saturate),
      }) as CSSProperties,
    [settings],
  );

  const updateField = useCallback(
    <K extends keyof PosterGlowSettings>(key: K, value: PosterGlowSettings[K]) => {
      setSettings((prev) => ({ ...prev, [key]: value }));
    },
    [],
  );

  const setNumeric = useCallback((key: keyof typeof POSTER_GLOW_LIMITS, raw: number) => {
    const { min, max, step } = POSTER_GLOW_LIMITS[key];
    const next = clampStep(raw, min, max, step);
    setSettings((prev) => ({ ...prev, [key]: next }));
  }, []);

  const reset = useCallback(() => {
    setSettings(DEFAULT_POSTER_GLOW_SETTINGS);
  }, []);

  return { settings, setSettings, cssVars, updateField, setNumeric, reset };
}
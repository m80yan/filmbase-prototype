import { useCallback, useEffect, useMemo, useState, type CSSProperties } from 'react';
import {
  DEFAULT_POSTER_GLOW_SETTINGS,
  POSTER_GLOW_STORAGE_KEY,
  normalizePosterGlowSettings,
  clampPosterGlowStep,
  POSTER_GLOW_LIMITS,
  type PosterGlowSettings,
} from './settings';

function readStoredPosterGlowSettings(): PosterGlowSettings {
  try {
    const raw = localStorage.getItem(POSTER_GLOW_STORAGE_KEY);
    if (!raw) return DEFAULT_POSTER_GLOW_SETTINGS;
    return normalizePosterGlowSettings(JSON.parse(raw) as Partial<PosterGlowSettings>);
  } catch {
    return DEFAULT_POSTER_GLOW_SETTINGS;
  }
}

/**
 * 海报发光参数：CSS 变量 + localStorage（刷新保留）。
 */
export function usePosterGlowSettings() {
  const [settings, setSettings] = useState<PosterGlowSettings>(() => readStoredPosterGlowSettings());

  useEffect(() => {
    try {
      localStorage.setItem(POSTER_GLOW_STORAGE_KEY, JSON.stringify(settings));
    } catch {
      /* ignore quota */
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

  const setNumeric = useCallback((key: keyof typeof POSTER_GLOW_LIMITS, raw: number) => {
    const { min, max, step } = POSTER_GLOW_LIMITS[key];
    const next = clampPosterGlowStep(raw, min, max, step);
    setSettings((prev) => ({ ...prev, [key]: next }));
  }, []);

  const updateField = useCallback(
    <K extends keyof PosterGlowSettings>(key: K, value: PosterGlowSettings[K]) => {
      setSettings((prev) => ({ ...prev, [key]: value }));
    },
    [],
  );

  const reset = useCallback(() => {
    setSettings(DEFAULT_POSTER_GLOW_SETTINGS);
  }, []);

  return { settings, cssVars, setNumeric, updateField, reset };
}
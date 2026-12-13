import { useCallback, useEffect, useMemo, useState, type CSSProperties } from 'react';

/** `localStorage` 键：启动 loading 海报墙边缘发光参数。 */
export const LOADING_POSTER_GLOW_STORAGE_KEY = 'filmbase.loading-poster-glow-settings-v1';

export type LoadingPosterGlowInteractionPreview = 'resting' | 'hover';

export type LoadingPosterGlowSettings = {
  glowEnabled: boolean;
  intensity: number;
  hoverIntensity: number;
  distance: number;
  scale: number;
  saturate: number;
  interactionPreview: LoadingPosterGlowInteractionPreview;
};

export const DEFAULT_LOADING_POSTER_GLOW_SETTINGS: LoadingPosterGlowSettings = {
  glowEnabled: true,
  intensity: 0.3,
  hoverIntensity: 0.42,
  distance: 20,
  scale: 1.1,
  saturate: 1.4,
  interactionPreview: 'resting',
};

export const LOADING_POSTER_GLOW_LIMITS = {
  intensity: { min: 0, max: 1, step: 0.01 },
  hoverIntensity: { min: 0, max: 1, step: 0.01 },
  distance: { min: 0, max: 64, step: 1 },
  scale: { min: 1, max: 1.2, step: 0.01 },
  saturate: { min: 1, max: 1.4, step: 0.01 },
} as const;

export type LoadingPosterGlowNumericKey = keyof typeof LOADING_POSTER_GLOW_LIMITS;

/**
 * 将数值钳制到指定范围并按步进对齐（用于滑杆与数字输入同步）。
 *
 * @param value 原始输入
 * @param min 最小值
 * @param max 最大值
 * @param step 步进
 */
export function clampLoadingPosterGlowStep(
  value: number,
  min: number,
  max: number,
  step: number,
): number {
  const clamped = Math.min(max, Math.max(min, value));
  const steps = Math.round((clamped - min) / step);
  return Math.min(max, Math.max(min, min + steps * step));
}

/**
 * 从 localStorage 读取 loading 发光参数（失败时回退默认值）。
 */
function readStoredLoadingPosterGlowSettings(): LoadingPosterGlowSettings {
  if (typeof window === 'undefined') return DEFAULT_LOADING_POSTER_GLOW_SETTINGS;
  try {
    const raw = window.localStorage.getItem(LOADING_POSTER_GLOW_STORAGE_KEY);
    if (!raw) return DEFAULT_LOADING_POSTER_GLOW_SETTINGS;
    const parsed = JSON.parse(raw) as Partial<LoadingPosterGlowSettings>;
    return { ...DEFAULT_LOADING_POSTER_GLOW_SETTINGS, ...parsed };
  } catch {
    return DEFAULT_LOADING_POSTER_GLOW_SETTINGS;
  }
}

/**
 * 序列化为可复制 JSON 字符串（与面板数值一致）。
 *
 * @param settings 当前参数
 */
export function formatLoadingPosterGlowSettingsForCopy(settings: LoadingPosterGlowSettings): string {
  const payload = {
    glowEnabled: settings.glowEnabled,
    intensity: settings.intensity,
    hoverIntensity: settings.hoverIntensity,
    distance: settings.distance,
    scale: settings.scale,
    saturate: settings.saturate,
  };
  return JSON.stringify(payload, null, 2);
}

/**
 * Loading 海报墙发光参数：实时更新 + localStorage 持久化。
 */
export function useLoadingPosterGlowSettings() {
  const [settings, setSettings] = useState<LoadingPosterGlowSettings>(() =>
    readStoredLoadingPosterGlowSettings(),
  );

  useEffect(() => {
    try {
      window.localStorage.setItem(LOADING_POSTER_GLOW_STORAGE_KEY, JSON.stringify(settings));
    } catch {
      /* 嵌入环境可能禁用 storage */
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
    <K extends keyof LoadingPosterGlowSettings>(key: K, value: LoadingPosterGlowSettings[K]) => {
      setSettings((prev) => ({ ...prev, [key]: value }));
    },
    [],
  );

  const setNumeric = useCallback((key: LoadingPosterGlowNumericKey, raw: number) => {
    const { min, max, step } = LOADING_POSTER_GLOW_LIMITS[key];
    const next = clampLoadingPosterGlowStep(raw, min, max, step);
    setSettings((prev) => ({ ...prev, [key]: next }));
  }, []);

  const reset = useCallback(() => {
    setSettings(DEFAULT_LOADING_POSTER_GLOW_SETTINGS);
  }, []);

  return { settings, setSettings, cssVars, updateField, setNumeric, reset };
}
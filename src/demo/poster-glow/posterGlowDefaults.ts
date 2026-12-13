/**
 * Demo 海报边缘发光参数的默认值与合法范围。
 */
export const POSTER_GLOW_STORAGE_KEY = 'filmbase-demo-poster-glow-settings-v1';

/** 海报展示尺寸（与 FilmDNA / 小海报一致）。 */
export const POSTER_WIDTH_PX = 114;
export const POSTER_HEIGHT_PX = 171;

export type PosterGlowInteractionPreview = 'resting' | 'hover';

export type PosterGlowSettings = {
  intensity: number;
  hoverIntensity: number;
  distance: number;
  scale: number;
  saturate: number;
  interactionPreview: PosterGlowInteractionPreview;
  backgroundTheme: 'dark' | 'light';
};

export const DEFAULT_POSTER_GLOW_SETTINGS: PosterGlowSettings = {
  intensity: 0.18,
  hoverIntensity: 0.55,
  distance: 32,
  scale: 1.1,
  saturate: 1.15,
  interactionPreview: 'resting',
  backgroundTheme: 'dark',
};

export const POSTER_GLOW_LIMITS = {
  intensity: { min: 0, max: 1, step: 0.01 },
  hoverIntensity: { min: 0, max: 1, step: 0.01 },
  distance: { min: 0, max: 64, step: 1 },
  scale: { min: 1, max: 1.2, step: 0.01 },
  saturate: { min: 1, max: 1.4, step: 0.01 },
} as const;

/**
 * 将数值钳制到指定范围并按步进对齐（用于滑杆与数字输入同步）。
 *
 * @param value 原始输入
 * @param min 最小值
 * @param max 最大值
 * @param step 步进
 */
export function clampStep(value: number, min: number, max: number, step: number): number {
  const clamped = Math.min(max, Math.max(min, value));
  const steps = Math.round((clamped - min) / step);
  return Math.min(max, Math.max(min, min + steps * step));
}

/**
 * 序列化为可复制 JSON 字符串（与面板数值一致）。
 *
 * @param settings 当前参数
 */
export function formatPosterGlowSettingsForCopy(settings: PosterGlowSettings): string {
  const payload = {
    intensity: settings.intensity,
    hoverIntensity: settings.hoverIntensity,
    distance: settings.distance,
    scale: settings.scale,
    saturate: settings.saturate,
  };
  return JSON.stringify(payload, null, 2);
}
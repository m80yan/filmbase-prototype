/**
 * 生产环境海报边缘发光参数：默认值、范围与持久化键。
 */
export const POSTER_GLOW_STORAGE_KEY = 'filmbase-poster-glow-settings-v1';

export type PosterGlowInteractionPreview = 'resting' | 'hover';

export type PosterGlowSettings = {
  /** 关闭时不渲染后层发光（仍可打开编辑器调参）。 */
  enabled: boolean;
  intensity: number;
  hoverIntensity: number;
  distance: number;
  scale: number;
  saturate: number;
  /** 编辑器内「模拟 hover 全墙」预览，不影响持久化以外的生产逻辑。 */
  interactionPreview: PosterGlowInteractionPreview;
};

export const DEFAULT_POSTER_GLOW_SETTINGS: PosterGlowSettings = {
  enabled: true,
  intensity: 0.55,
  hoverIntensity: 0.75,
  distance: 32,
  scale: 1.1,
  saturate: 1.15,
  interactionPreview: 'resting',
};

export const POSTER_GLOW_LIMITS = {
  intensity: { min: 0, max: 1, step: 0.01 },
  hoverIntensity: { min: 0, max: 1, step: 0.01 },
  distance: { min: 0, max: 64, step: 1 },
  scale: { min: 1, max: 1.2, step: 0.01 },
  saturate: { min: 1, max: 1.4, step: 0.01 },
} as const;

/**
 * @param value 输入值
 * @param min 最小
 * @param max 最大
 * @param step 步进
 */
export function clampPosterGlowStep(value: number, min: number, max: number, step: number): number {
  const clamped = Math.min(max, Math.max(min, value));
  const steps = Math.round((clamped - min) / step);
  return Math.min(max, Math.max(min, min + steps * step));
}

/**
 * @param settings 当前面板参数
 */
export function formatPosterGlowSettingsForCopy(
  settings: Pick<PosterGlowSettings, 'intensity' | 'hoverIntensity' | 'distance' | 'scale' | 'saturate'>,
): string {
  return JSON.stringify(
    {
      intensity: settings.intensity,
      hoverIntensity: settings.hoverIntensity,
      distance: settings.distance,
      scale: settings.scale,
      saturate: settings.saturate,
    },
    null,
    2,
  );
}

/**
 * @param raw localStorage 解析结果
 */
export function normalizePosterGlowSettings(raw: Partial<PosterGlowSettings> | null): PosterGlowSettings {
  const base = DEFAULT_POSTER_GLOW_SETTINGS;
  if (!raw || typeof raw !== 'object') return base;
  const limits = POSTER_GLOW_LIMITS;
  return {
    enabled: raw.enabled !== false,
    intensity: clampPosterGlowStep(Number(raw.intensity ?? base.intensity), limits.intensity.min, limits.intensity.max, limits.intensity.step),
    hoverIntensity: clampPosterGlowStep(
      Number(raw.hoverIntensity ?? base.hoverIntensity),
      limits.hoverIntensity.min,
      limits.hoverIntensity.max,
      limits.hoverIntensity.step,
    ),
    distance: clampPosterGlowStep(Number(raw.distance ?? base.distance), limits.distance.min, limits.distance.max, limits.distance.step),
    scale: clampPosterGlowStep(Number(raw.scale ?? base.scale), limits.scale.min, limits.scale.max, limits.scale.step),
    saturate: clampPosterGlowStep(Number(raw.saturate ?? base.saturate), limits.saturate.min, limits.saturate.max, limits.saturate.step),
    interactionPreview: raw.interactionPreview === 'hover' ? 'hover' : 'resting',
  };
}
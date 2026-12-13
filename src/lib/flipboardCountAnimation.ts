/**
 * ease-out 进度（0–1），用于侧栏计数动画。
 *
 * @param elapsedMs 已过时间
 * @param durationMs 总时长
 */
export function easeOutCountProgress(elapsedMs: number, durationMs: number): number {
  if (durationMs <= 0) return 1;
  const t = Math.min(1, Math.max(0, elapsedMs / durationMs));
  return 1 - (1 - t) ** 3;
}

/**
 * 单调逼近目标值，且不超过权威上界。
 *
 * @param progress ease-out 进度 0–1
 * @param target 目标总数
 * @param previousDisplay 上一帧展示值
 * @param authoritativeMax 权威上界
 */
export function monotonicCountDisplayForProgress(
  progress: number,
  target: number,
  previousDisplay: number,
  authoritativeMax: number | null,
): number {
  const ceiling = authoritativeMax ?? target;
  const clampedTarget = Math.min(ceiling, Math.max(0, target));
  const ideal = Math.floor(progress * clampedTarget);
  const next = Math.max(previousDisplay, ideal);
  return Math.min(ceiling, next);
}

/**
 * 数据先到时，用剩余预算计算动画时长（下限 300ms）。
 *
 * @param loadBudgetMs 启动预算（如 3000）
 * @param loadStartedAtMs `performance.now()` 起点
 * @param nowMs 当前时间
 */
export function countAnimationDurationMs(
  loadBudgetMs: number,
  loadStartedAtMs: number,
  nowMs: number,
): number {
  const remaining = loadBudgetMs - (nowMs - loadStartedAtMs);
  return Math.max(300, Math.min(loadBudgetMs, remaining));
}
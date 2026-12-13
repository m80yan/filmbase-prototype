export type ScrollPerformanceResult = {
  glowEnabled: boolean;
  durationMs: number;
  avgFps: number;
  minFps: number;
  longTaskCount: number;
  longTaskTotalMs: number;
  imageNodeCount: number;
};

/**
 * 在可滚动容器上模拟快速滚动并采样 FPS、长任务与 `<img>` 数量。
 *
 * @param scrollRoot 滚动容器
 * @param glowEnabled 当前是否开启后层发光（用于结果标注）
 */
export async function runScrollPerformanceProbe(
  scrollRoot: HTMLElement,
  glowEnabled: boolean,
): Promise<ScrollPerformanceResult> {
  const imageNodeCount = scrollRoot.querySelectorAll('img').length;

  let longTaskCount = 0;
  let longTaskTotalMs = 0;
  const longObserver =
    typeof PerformanceObserver !== 'undefined'
      ? new PerformanceObserver((list) => {
          for (const entry of list.getEntries()) {
            if (entry.duration >= 50) {
              longTaskCount += 1;
              longTaskTotalMs += entry.duration;
            }
          }
        })
      : null;

  try {
    longObserver?.observe({ type: 'longtask', buffered: true });
  } catch {
    /* Safari 等可能不支持 longtask */
  }

  const startTop = scrollRoot.scrollTop;
  const maxScroll = scrollRoot.scrollHeight - scrollRoot.clientHeight;
  const durationMs = 2800;
  const start = performance.now();

  let frames = 0;
  let minFps = Infinity;

  await new Promise<void>((resolve) => {
    let lastFrame = start;
    const tick = (now: number) => {
      frames += 1;
      const dt = now - lastFrame;
      if (dt > 0) {
        const fps = 1000 / dt;
        if (fps < minFps) minFps = fps;
      }
      lastFrame = now;

      const t = Math.min(1, (now - start) / durationMs);
      const ease = t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2;
      scrollRoot.scrollTop = startTop + maxScroll * ease;

      if (now - start < durationMs) {
        requestAnimationFrame(tick);
      } else {
        resolve();
      }
    };
    requestAnimationFrame(tick);
  });

  longObserver?.disconnect();
  scrollRoot.scrollTop = startTop;

  const elapsed = performance.now() - start;
  const avgFps = frames / (elapsed / 1000);
  if (!Number.isFinite(minFps)) minFps = avgFps;

  return {
    glowEnabled,
    durationMs: Math.round(elapsed),
    avgFps: Math.round(avgFps * 10) / 10,
    minFps: Math.round(minFps * 10) / 10,
    longTaskCount,
    longTaskTotalMs: Math.round(longTaskTotalMs),
    imageNodeCount,
  };
}
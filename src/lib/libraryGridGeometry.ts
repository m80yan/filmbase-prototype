import { GRID_POSTER_GAP_X_PX } from './libraryLoadingWallLayout';

/** 与 Grid 内容区 `px-8` 一致：左右各 32px。 */
export const GRID_VIEW_CONTENT_PADDING_X_PX = 32;

/** 与 `App.tsx` 网格海报尺寸 slider 一致。 */
export const GRID_POSTER_SIZE_MIN_PX = 170;
export const GRID_POSTER_SIZE_MAX_PX = 240;
export const GRID_POSTER_SIZE_STEP_PX = 10;

/** ResizeObserver 宽度更新默认阈值（px）。 */
export const LIBRARY_GRID_WIDTH_EPSILON_PX = 1;

/**
 * 读取元素内容区宽度（`getBoundingClientRect().width`）。
 *
 * @param element 网格或几何 probe
 */
export function readGridContentBoxWidthPx(element: HTMLElement): number {
  return element.getBoundingClientRect().width;
}

/** 按当前网格宽度折叠会产生相同 CSS Grid 列布局的海报尺寸候选。 */
export function getPosterSizeLevelsForGridWidth(gridWidthPx: number): number[] {
  if (gridWidthPx <= 0) return [];

  const levels: number[] = [];
  let previousColumnCount: number | null = null;
  for (
    let candidate = GRID_POSTER_SIZE_MIN_PX;
    candidate <= GRID_POSTER_SIZE_MAX_PX;
    candidate += GRID_POSTER_SIZE_STEP_PX
  ) {
    const columnCount = Math.max(
      1,
      Math.floor((gridWidthPx + GRID_POSTER_GAP_X_PX) / (candidate + GRID_POSTER_GAP_X_PX)),
    );
    if (columnCount === previousColumnCount) continue;
    levels.push(candidate);
    previousColumnCount = columnCount;
  }
  return levels;
}

/**
 * 在离散档位中选取与目标值最近的下标。
 *
 * @param levels 档位列表
 * @param posterSizePx 目标像素
 */
export function nearestPosterSizeLevelIndex(
  levels: readonly number[],
  posterSizePx: number,
): number {
  if (levels.length === 0) return 0;
  let nearestIndex = 0;
  for (let index = 1; index < levels.length; index += 1) {
    if (Math.abs(levels[index]! - posterSizePx) < Math.abs(levels[nearestIndex]! - posterSizePx)) {
      nearestIndex = index;
    }
  }
  return nearestIndex;
}

/**
 * `ResizeObserver` + `requestAnimationFrame` 节流；仅当宽度变化超过阈值时回调。
 *
 * @param element 被观察元素
 * @param onWidthChange 宽度变化回调
 * @param thresholdPx 最小变化量
 */
export function observeGridContentWidthPx(
  element: HTMLElement,
  onWidthChange: (widthPx: number) => void,
  thresholdPx = LIBRARY_GRID_WIDTH_EPSILON_PX,
): () => void {
  let rafId: number | null = null;
  let lastWidthPx = -1;

  const emitIfChanged = () => {
    const nextWidthPx = readGridContentBoxWidthPx(element);
    if (
      lastWidthPx >= 0 &&
      Math.abs(nextWidthPx - lastWidthPx) <= thresholdPx
    ) {
      return;
    }
    lastWidthPx = nextWidthPx;
    onWidthChange(nextWidthPx);
  };

  const ro = new ResizeObserver(() => {
    if (rafId !== null) return;
    rafId = window.requestAnimationFrame(() => {
      rafId = null;
      emitIfChanged();
    });
  });

  ro.observe(element);
  emitIfChanged();

  return () => {
    ro.disconnect();
    if (rafId !== null) window.cancelAnimationFrame(rafId);
  };
}
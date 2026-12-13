/** 与 `App.tsx` Grid `gap-x-6` 一致。 */
export const GRID_POSTER_GAP_X_PX = 24;
/** 与 `App.tsx` Grid `gap-y-10` 一致。 */
export const GRID_POSTER_ROW_GAP_Y_PX = 40;

/**
 * Figma `880-91` 仅保留列顶错落比例（列数与间距跟运行时 Grid 走）。
 */
export const FIGMA_LOADING_WALL_REF = {
  posterWidth: 114,
  /** 各列顶部错落偏移（参考稿 px，相对同一水平线）。 */
  columnTopOffsets: [0, 58, 22, 74, 36, 12],
} as const;

export type LoadingWallLayout = {
  posterWidth: number;
  posterHeight: number;
  columnGap: number;
  rowGap: number;
  columnCount: number;
  columnTopOffsets: number[];
  scale: number;
};

/**
 * 与 Grid `repeat(auto-fill, minmax(posterSize, 1fr))` 同列数。
 *
 * @param contentWidthPx Grid 几何 probe 内容区宽（与 `px-8` 内网格同宽）
 * @param posterSizePx slider 下限
 */
export function computeGridColumnCount(contentWidthPx: number, posterSizePx: number): number {
  if (contentWidthPx <= 0) return 1;
  return Math.max(
    1,
    Math.floor((contentWidthPx + GRID_POSTER_GAP_X_PX) / (posterSizePx + GRID_POSTER_GAP_X_PX)),
  );
}

/**
 * Grid `auto-fill minmax(posterSize, 1fr)` 下单列实际海报宽。
 *
 * @param contentWidthPx 主内容区内宽
 * @param posterSizePx slider 海报下限
 */
export function computeGridPosterColumnWidthPx(contentWidthPx: number, posterSizePx: number): number {
  if (contentWidthPx <= 0) return posterSizePx;
  const columnCount = computeGridColumnCount(contentWidthPx, posterSizePx);
  return (contentWidthPx - (columnCount - 1) * GRID_POSTER_GAP_X_PX) / columnCount;
}

/**
 * 加载墙尺寸：列宽/列数/间距与 Grid 一致，错落按 Figma 比例映射到每列。
 *
 * @param contentWidthPx 主列表区全宽（`mainPreviewHost` clientWidth）
 * @param posterSizePx 当前 `posterSize`
 */
/** 调参参考视口宽（与常见桌面主内容区一致）。 */
export const LOADING_WALL_TUNING_REF_CONTENT_WIDTH_PX = 1200;

/**
 * Notion embed 等窄视口：在已定稿 `columnGapMul` 上再按内容区宽度收放水平间距。
 *
 * @param contentWidthPx `mainPreviewHost` 宽
 * @param isEmbeddedInIframe 是否在 iframe（Notion embed）
 */
export function computeLoadingWallColumnGapViewportScale(
  contentWidthPx: number,
  isEmbeddedInIframe: boolean,
): number {
  if (contentWidthPx <= 0) return 1;
  if (!isEmbeddedInIframe) return 1;

  const minW = 360;
  const maxW = LOADING_WALL_TUNING_REF_CONTENT_WIDTH_PX;
  const t = Math.max(0, Math.min(1, (contentWidthPx - minW) / (maxW - minW)));
  /** 越窄间隙倍率越低，避免 embed 里「沟」过宽。 */
  return 0.5 + 0.5 * t;
}

/**
 * 加载墙尺寸：列宽/列数/间距与 Grid 一致，错落按 Figma 比例映射到每列。
 *
 * @param contentWidthPx 主列表区全宽（`mainPreviewHost` clientWidth）
 * @param posterSizePx 当前 `posterSize`
 */
export function computeLoadingWallLayout(
  contentWidthPx: number,
  posterSizePx: number,
): LoadingWallLayout {
  const columnCount = computeGridColumnCount(contentWidthPx, posterSizePx);
  const posterWidth = computeGridPosterColumnWidthPx(contentWidthPx, posterSizePx);
  const posterHeight = posterWidth * (3 / 2);
  const staggerScale = posterWidth / FIGMA_LOADING_WALL_REF.posterWidth;
  const columnTopOffsets = Array.from({ length: columnCount }, (_, columnIndex) => {
    const figmaOffset =
      FIGMA_LOADING_WALL_REF.columnTopOffsets[
        columnIndex % FIGMA_LOADING_WALL_REF.columnTopOffsets.length
      ] ?? 0;
    return figmaOffset * staggerScale;
  });

  return {
    posterWidth,
    posterHeight,
    columnGap: GRID_POSTER_GAP_X_PX,
    rowGap: GRID_POSTER_ROW_GAP_Y_PX,
    columnCount,
    columnTopOffsets,
    scale: staggerScale,
  };
}
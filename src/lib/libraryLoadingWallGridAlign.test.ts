import { describe, expect, it } from 'vitest';
import {
  computeGridColumnCount,
  computeGridPosterColumnWidthPx,
  computeLoadingWallLayout,
} from './libraryLoadingWallLayout';
import { LIBRARY_LOADING_WALL_TUNING } from './libraryLoadingWallDebug';

/** 模拟常见主内容区内宽（视口 − 侧栏 − `px-8` − gutter 量级）。 */
const INNER_WIDTHS_PX = [736, 936, 1136] as const;

describe('loading wall / grid pixel alignment (formula)', () => {
  it('matches grid column count and cell width at inner content widths', () => {
    const posterSizePx = 170;
    for (const innerWidthPx of INNER_WIDTHS_PX) {
      const layout = computeLoadingWallLayout(innerWidthPx, posterSizePx);
      const columnCount = computeGridColumnCount(innerWidthPx, posterSizePx);
      const cellWidth = computeGridPosterColumnWidthPx(innerWidthPx, posterSizePx);

      expect(layout.columnCount).toBe(columnCount);
      expect(layout.posterWidth).toBeCloseTo(cellWidth, 4);
      expect(layout.posterHeight).toBeCloseTo(cellWidth * 1.5, 4);
      expect(layout.columnGap * LIBRARY_LOADING_WALL_TUNING.columnGapMul).toBe(24);
      expect(layout.rowGap * LIBRARY_LOADING_WALL_TUNING.rowGapMul).toBe(40);

      const rowWidth =
        columnCount * layout.posterWidth + (columnCount - 1) * layout.columnGap;
      expect(rowWidth).toBeCloseTo(innerWidthPx, 4);
    }
  });
});
import { describe, expect, it } from 'vitest';
import {
  computeGridColumnCount,
  computeGridPosterColumnWidthPx,
  computeLoadingWallColumnGapViewportScale,
  computeLoadingWallLayout,
  GRID_POSTER_GAP_X_PX,
  GRID_POSTER_ROW_GAP_Y_PX,
} from './libraryLoadingWallLayout';

describe('loading wall layout', () => {
  it('matches grid column width for poster size', () => {
    const width = computeGridPosterColumnWidthPx(1200, 170);
    expect(width).toBeGreaterThanOrEqual(170);
  });

  it('reduces horizontal gap scale in narrow iframe embeds', () => {
    expect(computeLoadingWallColumnGapViewportScale(800, true)).toBeLessThan(1);
    expect(computeLoadingWallColumnGapViewportScale(800, false)).toBe(1);
    expect(computeLoadingWallColumnGapViewportScale(1200, true)).toBe(1);
  });

  it('uses grid column count and gap-y-10 / gap-x-6 spacing', () => {
    const contentWidthPx = 1100;
    const posterSizePx = 170;
    const layout = computeLoadingWallLayout(contentWidthPx, posterSizePx);
    const columnCount = computeGridColumnCount(contentWidthPx, posterSizePx);

    expect(layout.columnTopOffsets).toHaveLength(columnCount);
    expect(layout.columnGap).toBe(GRID_POSTER_GAP_X_PX);
    expect(layout.rowGap).toBe(GRID_POSTER_ROW_GAP_Y_PX);
    expect(layout.posterHeight).toBeCloseTo(layout.posterWidth * 1.5, 4);

    const rowWidth =
      columnCount * layout.posterWidth + (columnCount - 1) * layout.columnGap;
    expect(rowWidth).toBeCloseTo(contentWidthPx, 4);
  });
});
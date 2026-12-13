import { describe, expect, it } from 'vitest';
import {
  computeGridColumnCount,
  computeGridPosterColumnWidthPx,
  computeLoadingWallLayout,
  GRID_POSTER_GAP_X_PX,
  GRID_POSTER_ROW_GAP_Y_PX,
} from './libraryLoadingWallLayout';
import { getPosterSizeLevelsForGridWidth, nearestPosterSizeLevelIndex } from './libraryGridGeometry';

describe('libraryGridGeometry', () => {
  it('matches loading wall row width when gap multipliers are 1', () => {
    const contentWidthPx = 936;
    const posterSizePx = 170;
    const layout = computeLoadingWallLayout(contentWidthPx, posterSizePx);
    const columnCount = computeGridColumnCount(contentWidthPx, posterSizePx);

    expect(layout.columnGap).toBe(GRID_POSTER_GAP_X_PX);
    expect(layout.rowGap).toBe(GRID_POSTER_ROW_GAP_Y_PX);
    const rowWidth =
      columnCount * layout.posterWidth + (columnCount - 1) * layout.columnGap;
    expect(rowWidth).toBeCloseTo(contentWidthPx, 4);
  });

  it('recomputes poster size levels when grid inner width changes', () => {
    const narrow = getPosterSizeLevelsForGridWidth(800);
    const wide = getPosterSizeLevelsForGridWidth(1200);
    expect(narrow.length).toBeGreaterThanOrEqual(2);
    expect(wide.length).toBeGreaterThanOrEqual(2);
    const narrowIndex = nearestPosterSizeLevelIndex(narrow, 175);
    const wideIndex = nearestPosterSizeLevelIndex(wide, 175);
    expect(narrow[narrowIndex]).toBeGreaterThanOrEqual(170);
    expect(wide[wideIndex]).toBeGreaterThanOrEqual(170);
  });
});
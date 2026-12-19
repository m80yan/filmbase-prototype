import { describe, expect, it } from 'vitest';
import {
  VHS_BOX_STANDARD_HEIGHT,
  VHS_REAL_BOX_MM,
  vhsBoxDimensionsFromSpread,
  vhsSpreadUvSlices,
} from './vhsBoxGeometry';
import { VHS_SLIPCASE_FOLDS } from './vhsSleeveCatalog';

describe('vhsBoxDimensionsFromSpread', () => {
  it('calibrates box height/width to real VHS proportions (190x102x25 mm) and derives depth from folds', () => {
    const dims = vhsBoxDimensionsFromSpread(1586, 1130, VHS_SLIPCASE_FOLDS);
    expect(dims.height).toBeCloseTo(VHS_BOX_STANDARD_HEIGHT, 6);
    expect(dims.height / dims.width).toBeCloseTo(VHS_REAL_BOX_MM.height / VHS_REAL_BOX_MM.width, 5);
    expect(dims.depth / dims.width).toBeCloseTo(VHS_REAL_BOX_MM.depth / VHS_REAL_BOX_MM.width, 5);
  });
});

describe('vhsSpreadUvSlices', () => {
  it('splits back, spine and front from left to right', () => {
    expect(vhsSpreadUvSlices({ left: 0.45, right: 0.55 })).toEqual({
      back: [0, 0.45],
      spine: [0.45, 0.55],
      front: [0.55, 1],
    });
  });
});

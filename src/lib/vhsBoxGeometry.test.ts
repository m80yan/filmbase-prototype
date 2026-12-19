import { describe, expect, it } from 'vitest';
import { vhsBoxDimensionsFromSpread, vhsSpreadUvSlices } from './vhsBoxGeometry';
import { VHS_SLIPCASE_FOLDS } from './vhsSleeveCatalog';

describe('vhsBoxDimensionsFromSpread', () => {
  it('normalizes front width to 1 and derives depth and height from folds', () => {
    const dims = vhsBoxDimensionsFromSpread(242, 190, VHS_SLIPCASE_FOLDS);
    expect(dims.width).toBe(1);
    expect(dims.depth).toBeCloseTo(26 / 108, 5);
    expect(dims.height).toBeCloseTo(190 / 108, 5);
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

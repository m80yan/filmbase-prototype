import { describe, expect, it } from 'vitest';
import {
  remapVhsSleeveU,
  resolveVhsCaseType,
  VHS_CASE_DIMENSIONS_MM,
  vhsBoxDimensionsFromSpread,
  vhsDefaultFoldsForCaseType,
  vhsSpreadUvSlices,
} from './vhsBoxGeometry';

describe('VHS_CASE_DIMENSIONS_MM & folds', () => {
  it('hardcodes slipcase 190x108x26 and clamshell 201x120x27 mm with matching folds', () => {
    expect(VHS_CASE_DIMENSIONS_MM.slipcase).toEqual({ height: 190, width: 108, depth: 26 });
    expect(VHS_CASE_DIMENSIONS_MM.clamshell).toEqual({ height: 201, width: 120, depth: 27 });

    const slipFolds = vhsDefaultFoldsForCaseType('slipcase');
    expect(slipFolds.left).toBeCloseTo(108 / 242, 6);
    expect(slipFolds.right).toBeCloseTo(134 / 242, 6);

    const clamFolds = vhsDefaultFoldsForCaseType('clamshell');
    expect(clamFolds.left).toBeCloseTo(120 / 267, 6);
    expect(clamFolds.right).toBeCloseTo(147 / 267, 6);
  });

  it('defaults unknown caseType to clamshell', () => {
    expect(resolveVhsCaseType(undefined)).toBe('clamshell');
    expect(resolveVhsCaseType(null)).toBe('clamshell');
    expect(resolveVhsCaseType('slipcase')).toBe('slipcase');
  });
});

describe('vhsBoxDimensionsFromSpread', () => {
  it('normalizes width=1, depth=(right-left)/(1-right), height=imgH/(imgW*(1-right))', () => {
    const slipFolds = vhsDefaultFoldsForCaseType('slipcase');
    const dims = vhsBoxDimensionsFromSpread(242, 190, slipFolds);
    expect(dims.width).toBe(1);
    expect(dims.depth).toBeCloseTo(26 / 108, 5);
    expect(dims.height).toBeCloseTo(190 / 108, 5);
  });
});

describe('remapVhsSleeveU', () => {
  it('maps canonical [0, 0.45, 0.55, 1] stops onto [0, foldLeft, foldRight, 1]', () => {
    const folds = { left: 0.453, right: 0.544 };
    expect(remapVhsSleeveU(0, folds)).toBeCloseTo(0, 6);
    expect(remapVhsSleeveU(0.45, folds)).toBeCloseTo(0.453, 6);
    expect(remapVhsSleeveU(0.5, folds)).toBeCloseTo((0.453 + 0.544) / 2, 6);
    expect(remapVhsSleeveU(0.55, folds)).toBeCloseTo(0.544, 6);
    expect(remapVhsSleeveU(1, folds)).toBeCloseTo(1, 6);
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

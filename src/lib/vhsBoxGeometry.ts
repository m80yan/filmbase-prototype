/**
 * VHS 3D 盒型参数与归一化公式（按 videotapes.io 源码提取数值）。
 *
 * - slipcase：高 190 × 宽 108 × 厚 26 mm
 * - clamshell：高 201 × 宽 120 × 厚 27 mm
 * - folds 公式：left = width / (2 * width + depth)，right = (width + depth) / (2 * width + depth)
 * - 归一化：width = 1；depth = (right - left) / (1 - right)；height = imageHeight / (imageWidth * (1 - right))
 */

export type VhsCaseType = 'clamshell' | 'slipcase';

export type VhsBoxDimensions = {
  width: number;
  height: number;
  depth: number;
};

export type VhsSpreadFolds = {
  left: number;
  right: number;
};

/** 源码提取的两种盒型物理尺寸（mm）。 */
export const VHS_CASE_DIMENSIONS_MM: Record<
  VhsCaseType,
  { height: number; width: number; depth: number }
> = {
  slipcase: { height: 190, width: 108, depth: 26 },
  clamshell: { height: 201, width: 120, depth: 27 },
} as const;

/** Clamshell GLB 解析原生尺寸（m，1 mm = 0.001 m）。 */
export const VHS_CLAMSHELL_NATIVE_M = {
  caseBody: {
    width: 0.1247,
    height: 0.204,
    depth: 0.0294,
    /** GLB x 范围 -62.2..62.5 mm，中心 +0.15 mm。 */
    centerX: 0.00015,
    /** GLB 未给圆角半径，按参考图取估计值 2.5 mm（2–3 mm 区间）。 */
    bevelRadius: 0.0025,
  },
  sleeve: {
    width: 0.12,
    height: 0.196,
    depth: 0.03,
    /** GLB x 范围 -62.5..57.5 mm，中心 -2.5 mm。 */
    centerX: -0.0025,
  },
  tape: {
    width: 0.104,
    height: 0.188,
    depth: 0.025,
    centerX: -0.0025,
  },
  /** 壳体 x 归一化偏移系数：0.0025 * scaleX。 */
  xOffsetNative: 0.0025,
  /** 透明壳材质厚度（1.2 mm）。 */
  shellThicknessM: 0.0012,
} as const;

/**
 * 按盒型物理尺寸（mm）计算默认折线比例。
 *
 * @param caseType 盒型
 */
export function vhsDefaultFoldsForCaseType(caseType: VhsCaseType): VhsSpreadFolds {
  const { width, depth } = VHS_CASE_DIMENSIONS_MM[caseType];
  const total = 2 * width + depth;
  return {
    left: width / total,
    right: (width + depth) / total,
  };
}

/**
 * 目录条目未标注 caseType 时默认按 clamshell 渲染。
 *
 * @param caseType 目录中的可选盒型字段
 */
export function resolveVhsCaseType(caseType?: VhsCaseType | null): VhsCaseType {
  return caseType ?? 'clamshell';
}

/**
 * 按源码归一化公式从展开图尺寸与折线计算 3D 盒宽/高/厚。
 *
 * @param imageWidth 展开图像素宽
 * @param imageHeight 展开图像素高
 * @param folds 书脊左右折线（占展开图宽比例）
 */
export function vhsBoxDimensionsFromSpread(
  imageWidth: number,
  imageHeight: number,
  folds: VhsSpreadFolds,
): VhsBoxDimensions {
  const frontFraction = Math.max(0.05, 1 - folds.right);
  const spineFraction = Math.max(0.02, folds.right - folds.left);
  return {
    width: 1,
    depth: spineFraction / frontFraction,
    height: imageHeight / (imageWidth * frontFraction),
  };
}

/**
 * 将 Clamshell Sleeve 源 UV 停靠点 `[0, 0.45, 0.55, 1]` 线性重映射到 `[0, foldLeft, foldRight, 1]`。
 *
 * @param sourceU 源 U（0..1）
 * @param folds 目标折线
 */
export function remapVhsSleeveU(sourceU: number, folds: VhsSpreadFolds): number {
  const u = Math.max(0, Math.min(1, sourceU));
  if (u <= 0.45) {
    return (u / 0.45) * folds.left;
  }
  if (u <= 0.55) {
    return folds.left + ((u - 0.45) / 0.1) * (folds.right - folds.left);
  }
  return folds.right + ((u - 0.55) / 0.45) * (1 - folds.right);
}

/**
 * 展开图 UV 切片：back [0, left]、spine [left, right]、front [right, 1]。
 *
 * @param folds 折线比例
 */
export function vhsSpreadUvSlices(folds: VhsSpreadFolds): {
  back: [number, number];
  spine: [number, number];
  front: [number, number];
} {
  return {
    back: [0, folds.left],
    spine: [folds.left, folds.right],
    front: [folds.right, 1],
  };
}

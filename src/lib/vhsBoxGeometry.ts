/**
 * 把展开图 folds 收成参数化 VHS 盒体尺寸。
 * 长/宽/厚比例按真实标准 VHS 封套（高 190 × 宽 102 × 厚 25 mm）校准；
 * 书脊厚度按每张展开图实测折线（spine / front）推导，避免书脊字样拉伸。
 */

export type VhsBoxDimensions = {
  width: number;
  height: number;
  depth: number;
};

export type VhsSpreadFolds = {
  left: number;
  right: number;
};

/** 真实标准 VHS 封套尺寸（mm）：高 190 × 宽 102 × 厚 25。 */
export const VHS_REAL_BOX_MM = {
  width: 102,
  height: 190,
  depth: 25,
} as const;

/** 舞台盒体基准高度（Three.js 世界单位），保证 FOV 30°、z=3.6 且俯仰 ±0.7 rad 时不裁角。 */
export const VHS_BOX_STANDARD_HEIGHT = 1.62;

/**
 * 按真实 VHS 盒高宽比（190 : 102）校准宽与高，并按折线推导书脊厚度。
 *
 * @param _imageWidth 展开图像素宽（保留签名兼容调用方）
 * @param _imageHeight 展开图像素高（保留签名兼容调用方）
 * @param folds 书脊左右折线，占展开图宽度的比例
 */
export function vhsBoxDimensionsFromSpread(
  _imageWidth: number,
  _imageHeight: number,
  folds: VhsSpreadFolds,
): VhsBoxDimensions {
  const frontFraction = Math.max(0.05, 1 - folds.right);
  const spineFraction = Math.max(0.02, folds.right - folds.left);
  const height = VHS_BOX_STANDARD_HEIGHT;
  const width = height * (VHS_REAL_BOX_MM.width / VHS_REAL_BOX_MM.height);
  return {
    width,
    height,
    depth: width * (spineFraction / frontFraction),
  };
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

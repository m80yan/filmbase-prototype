/**
 * 把展开图 folds 收成参数化盒体尺寸。算法对齐 videotapes.io 公开前端的比例，代码自写。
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

/**
 * 正面宽度归一为 1；厚度 = 书脊占正面宽的比例；高度按展开图像素比。
 *
 * @param imageWidth 展开图像素宽
 * @param imageHeight 展开图像素高
 * @param folds 书脊左右折线，占展开图宽度的比例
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

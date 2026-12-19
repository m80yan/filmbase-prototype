/**
 * VHS 3D 把玩参数。数值来自 videotapes.io 公开 3D 前端的行为测量，实现自写。
 *
 * 原站：自转 `rotation.y += 0.35 * dt`；横拖 `* 0.01` rad/px；竖拖 `* 0.006` 并钳 ±0.7。
 * 工单里的「约 5°/秒、500–600px/圈」是估测；并排对比以原站实测为准。
 */

/** 入场自转角速度，弧度/秒。0.35 rad/s ≈ 20.05 °/s。 */
export const VHS_AUTO_SPIN_RAD_PER_SEC = 0.35;

/** 横拖灵敏度，弧度/像素。一圈约 628 px。 */
export const VHS_YAW_RAD_PER_PX = 0.01;

/** 竖拖灵敏度，弧度/像素。 */
export const VHS_PITCH_RAD_PER_PX = 0.006;

/** 俯仰钳制，弧度。±0.7 rad ≈ ±40.1°。 */
export const VHS_PITCH_CLAMP_RAD = 0.7;

/** 相机垂直焦距，度。 */
export const VHS_CAMERA_FOV_DEG = 30;

/** 相机初始位置。 */
export const VHS_CAMERA_POSITION = { x: 0, y: 0.25, z: 3.6 } as const;

/** 滚轮缩放最近距离。 */
export const VHS_ZOOM_MIN_DISTANCE = 1;

/** 滚轮缩放最远距离。 */
export const VHS_ZOOM_MAX_DISTANCE = 9;

/** 侧栏缩小盒高度，px（72px × 2）。 */
export const VHS_SIDEBAR_BOX_HEIGHT_PX = 144;

/** 侧栏收成 w-0 时舞台左下角浮动兜底入口高度，px（维持现行）。 */
export const VHS_FLOATING_BOX_HEIGHT_PX = 72;

/**
 * 把俯仰角钳在原站范围内。
 *
 * @param pitchRad 当前俯仰，弧度
 */
export function clampVhsPitch(pitchRad: number): number {
  return Math.max(-VHS_PITCH_CLAMP_RAD, Math.min(VHS_PITCH_CLAMP_RAD, pitchRad));
}

/**
 * 把 yaw 收到 (-π, π]，便于测试；渲染仍可无限累加。
 *
 * @param yawRad 当前偏航，弧度
 */
export function wrapVhsYaw(yawRad: number): number {
  const tau = Math.PI * 2;
  let wrapped = yawRad % tau;
  if (wrapped > Math.PI) wrapped -= tau;
  if (wrapped <= -Math.PI) wrapped += tau;
  return wrapped;
}

/**
 * 按指针位移更新姿态。横拖改 yaw，竖拖改 pitch 并钳制。
 *
 * @param yawRad 当前偏航
 * @param pitchRad 当前俯仰
 * @param dxPx 水平位移
 * @param dyPx 垂直位移
 */
export function applyVhsDrag(
  yawRad: number,
  pitchRad: number,
  dxPx: number,
  dyPx: number,
): { yawRad: number; pitchRad: number } {
  return {
    yawRad: yawRad + dxPx * VHS_YAW_RAD_PER_PX,
    pitchRad: clampVhsPitch(pitchRad + dyPx * VHS_PITCH_RAD_PER_PX),
  };
}

/**
 * 入场自转一步。拖拽期间调用方应停止调用本函数。
 *
 * @param yawRad 当前偏航
 * @param dtSec 帧间隔秒
 */
export function stepVhsAutoSpin(yawRad: number, dtSec: number): number {
  return yawRad + VHS_AUTO_SPIN_RAD_PER_SEC * dtSec;
}

/**
 * 滚轮缩放：靠近 / 远离相机，钳在原站距离范围。
 *
 * @param distance 当前相机距离
 * @param deltaY 滚轮 deltaY，正向为远离
 */
export function applyVhsWheelZoom(distance: number, deltaY: number): number {
  const next = distance * Math.pow(0.95, -deltaY * 0.01);
  return Math.max(VHS_ZOOM_MIN_DISTANCE, Math.min(VHS_ZOOM_MAX_DISTANCE, next));
}

import { describe, expect, it } from 'vitest';
import {
  applyVhsDrag,
  applyVhsWheelZoom,
  clampVhsPitch,
  stepVhsAutoSpin,
  VHS_AUTO_SPIN_RAD_PER_SEC,
  VHS_PITCH_CLAMP_RAD,
  wrapVhsYaw,
} from './vhsViewerControls';

describe('vhsViewerControls', () => {
  it('spins at the measured 0.35 rad/s', () => {
    expect(stepVhsAutoSpin(0, 1)).toBeCloseTo(VHS_AUTO_SPIN_RAD_PER_SEC, 8);
    expect((VHS_AUTO_SPIN_RAD_PER_SEC * 180) / Math.PI).toBeCloseTo(20.05, 1);
  });

  it('maps a 628 px horizontal drag to about one turn', () => {
    const next = applyVhsDrag(0, 0, 628, 0);
    expect(next.yawRad).toBeCloseTo(6.28, 2);
    expect(next.pitchRad).toBe(0);
  });

  it('clamps pitch to ±0.7 rad and does not add inertia fields', () => {
    expect(clampVhsPitch(2)).toBe(VHS_PITCH_CLAMP_RAD);
    expect(clampVhsPitch(-2)).toBe(-VHS_PITCH_CLAMP_RAD);
    expect(applyVhsDrag(0, 0.69, 0, 20).pitchRad).toBe(VHS_PITCH_CLAMP_RAD);
  });

  it('wraps yaw for tests without limiting live rotation', () => {
    expect(wrapVhsYaw(Math.PI * 2 + 0.2)).toBeCloseTo(0.2, 8);
  });

  it('clamps wheel zoom to the original distance range', () => {
    expect(applyVhsWheelZoom(3.6, -10000)).toBe(1);
    expect(applyVhsWheelZoom(3.6, 10000)).toBe(9);
  });
});

import { describe, expect, it } from 'vitest';
import {
  countAnimationDurationMs,
  easeOutCountProgress,
  monotonicCountDisplayForProgress,
} from './flipboardCountAnimation';

describe('flipboardCountAnimation', () => {
  it('ease-out reaches 1 at duration end', () => {
    expect(easeOutCountProgress(3000, 3000)).toBeCloseTo(1, 5);
    expect(easeOutCountProgress(0, 3000)).toBe(0);
  });

  it('stays monotonic and never exceeds authoritative max', () => {
    let prev = 0;
    for (let t = 0; t <= 3000; t += 300) {
      const progress = easeOutCountProgress(t, 3000);
      const next = monotonicCountDisplayForProgress(progress, 99, prev, 99);
      expect(next).toBeGreaterThanOrEqual(prev);
      expect(next).toBeLessThanOrEqual(99);
      prev = next;
    }
    expect(prev).toBe(99);
  });

  it('shortens duration when data arrives late in budget', () => {
    const d = countAnimationDurationMs(3000, 0, 2500);
    expect(d).toBe(500);
    expect(countAnimationDurationMs(3000, 0, 0)).toBe(3000);
  });
});
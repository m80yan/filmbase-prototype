import React, { useEffect, useRef, useState } from 'react';
import { clampSidebarFilmsCount } from '../lib/librarySidebarFilmsCount';
import {
  countAnimationDurationMs,
  easeOutCountProgress,
  monotonicCountDisplayForProgress,
} from '../lib/flipboardCountAnimation';

type FlipboardCounterProps = {
  /** 目标总数；`null` 表示未知（显示 `—`）。 */
  value: number | null;
  /** 权威上界，展示不得超过。 */
  authoritativeMax?: number | null;
  /** loading 期间是否播放单调 count-up。 */
  animate?: boolean;
  /** 启动预算（ms），与 loading 墙一致。 */
  loadBudgetMs?: number;
  /** `performance.now()` 片库 loading 起点。 */
  loadStartedAtMs?: number;
  className?: string;
};

/**
 * 侧栏 All Films 计数：未知为 `—`；已知时可单调 ease-out count-up 至权威总数。
 *
 * @param props 目标、动画与样式
 */
export function FlipboardCounter({
  value,
  authoritativeMax = null,
  animate = false,
  loadBudgetMs = 3000,
  loadStartedAtMs,
  className,
}: FlipboardCounterProps) {
  const [display, setDisplay] = useState(0);
  const frameRef = useRef<number | null>(null);
  const displayRef = useRef(0);

  useEffect(() => {
    displayRef.current = display;
  }, [display]);

  useEffect(() => {
    if (value == null) {
      if (frameRef.current !== null) cancelAnimationFrame(frameRef.current);
      setDisplay(0);
      displayRef.current = 0;
      return;
    }

    const target = clampSidebarFilmsCount(value, authoritativeMax ?? value);
    const ceiling = authoritativeMax ?? target;

    if (!animate) {
      if (frameRef.current !== null) cancelAnimationFrame(frameRef.current);
      setDisplay(target);
      displayRef.current = target;
      return;
    }

    const startedAt =
      loadStartedAtMs ?? (typeof performance !== 'undefined' ? performance.now() : 0);
    const durationMs = countAnimationDurationMs(
      loadBudgetMs,
      startedAt,
      typeof performance !== 'undefined' ? performance.now() : startedAt,
    );
    const animStartedAt = typeof performance !== 'undefined' ? performance.now() : 0;

    const tick = (now: number) => {
      const elapsed = now - animStartedAt;
      const progress = easeOutCountProgress(elapsed, durationMs);
      setDisplay((prev) => {
        const next = monotonicCountDisplayForProgress(
          progress,
          target,
          Math.max(prev, displayRef.current),
          ceiling,
        );
        displayRef.current = next;
        if (progress >= 1 || next >= target) {
          const finalValue = clampSidebarFilmsCount(target, ceiling);
          displayRef.current = finalValue;
          return finalValue;
        }
        return next;
      });
      if (elapsed < durationMs) {
        frameRef.current = requestAnimationFrame(tick);
      }
    };

    frameRef.current = requestAnimationFrame(tick);
    return () => {
      if (frameRef.current !== null) cancelAnimationFrame(frameRef.current);
    };
  }, [value, authoritativeMax, animate, loadBudgetMs, loadStartedAtMs]);

  if (value == null) {
    return (
      <span
        className={`tabular-nums leading-none text-white/35 ${className ?? ''}`}
        data-testid="flipboard-counter"
        aria-hidden
      >
        —
      </span>
    );
  }

  const ceiling = authoritativeMax ?? value;
  const shown = clampSidebarFilmsCount(display, ceiling);
  return (
    <span className={`tabular-nums leading-none ${className ?? ''}`} data-testid="flipboard-counter">
      {shown}
    </span>
  );
}
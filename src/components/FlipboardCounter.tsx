import React from 'react';
import { clampSidebarFilmsCount } from '../lib/librarySidebarFilmsCount';

type FlipboardCounterProps = {
  /** 展示值；`null` 表示未知（显示 `—`）。 */
  value: number | null;
  /** 权威上界，展示不得超过（通常等于片库总数）。 */
  authoritativeMax?: number | null;
  className?: string;
};

/**
 * 侧栏 All Films 计数：总数已知时直接显示真实值，未知时 `—`。
 *
 * @param props 目标值与权威上界
 */
export function FlipboardCounter({
  value,
  authoritativeMax = null,
  className,
}: FlipboardCounterProps) {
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

  const shown = clampSidebarFilmsCount(value, authoritativeMax ?? value);
  return (
    <span className={`tabular-nums leading-none ${className ?? ''}`} data-testid="flipboard-counter">
      {shown}
    </span>
  );
}
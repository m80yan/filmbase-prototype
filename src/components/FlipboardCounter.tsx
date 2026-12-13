import React, { useEffect, useRef, useState } from 'react';

type FlipboardCounterProps = {
  /** 为 null 时持续翻动；有值时定格显示。 */
  value: number | null;
  className?: string;
};

/**
 * 侧栏 All Films 计数：加载期翻动，就绪后停在目标值。
 *
 * @param props 目标值与样式
 */
export function FlipboardCounter({ value, className }: FlipboardCounterProps) {
  const [display, setDisplay] = useState(0);
  const frameRef = useRef<number | null>(null);

  useEffect(() => {
    if (value != null) {
      if (frameRef.current !== null) cancelAnimationFrame(frameRef.current);
      setDisplay(value);
      return;
    }

    let lastTick = 0;
    const tick = (now: number) => {
      if (now - lastTick > 90) {
        lastTick = now;
        setDisplay(Math.floor(Math.random() * 1000));
      }
      frameRef.current = requestAnimationFrame(tick);
    };
    frameRef.current = requestAnimationFrame(tick);
    return () => {
      if (frameRef.current !== null) cancelAnimationFrame(frameRef.current);
    };
  }, [value]);

  return (
    <span className={`tabular-nums leading-none ${className ?? ''}`} data-testid="flipboard-counter">
      {display}
    </span>
  );
}
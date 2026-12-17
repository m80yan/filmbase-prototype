import React, { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';

/** 拖拽手柄 32px 命中区；图标仍通过内部对齐与 GENRE 标题 chevron 保持同列。 */
const GENRE_SIDEBAR_HANDLE_HIT_AREA_PX = 32;
/** 侧栏滚动区为 scrollbar gutter 预留的空间；继承 `.filmbase-scrollbar` 的 8px 配置。 */
const GENRE_SIDEBAR_SCROLLBAR_GUTTER = 'var(--filmbase-scrollbar-gutter, 8px)';
const PREFADED_GENRE_ICON_SLUGS = new Set([
  'adventure', 'comedy', 'fantasy', 'horror', 'lasso', 'mystery', 'romance', 'sci-fi',
]);
export const GENRE_HOVER_ICON_SLUGS = new Set([
  'adventure', 'comedy', 'fantasy', 'horror', 'lasso', 'mystery', 'romance', 'sci-fi',
]);

export type GenreSidebarItemProps = {
  label: string;
  count?: number;
  active: boolean;
  iconSlug: string;
  onClick: () => void;
  onHandlePointerDown: (e: React.PointerEvent<HTMLSpanElement>) => void;
  isDragging: boolean;
  isInert: boolean;
  /** Preview 收拢行：不筛选、不拖拽，仍可 hover（给 AI estimated）。 */
  locked?: boolean;
  /**
   * 悬停 0.5s 后的说明，例如 `AI estimated`。有百分比时出现在百分比右侧 12px，否则在光标右侧。
   * 样式与顶栏控件提示一致。
   */
  hoverNote?: string;
  /**
   * Preview 百分比，如 `50%`。右缘距侧栏右缘 40px。
   * 行在 `aside` 的 `pr-4`（16px）里，所以相对本行是 24px。
   */
  trailingLabel?: string;
};

/**
 * 侧栏 Genre 行：左列图标+筛选；右列 16px 与标题 chevron 对齐的拖拽图标。
 */
export default function GenreSidebarItem({
  label,
  count,
  active,
  iconSlug,
  onClick,
  onHandlePointerDown,
  isDragging,
  isInert,
  locked = false,
  hoverNote,
  trailingLabel,
}: GenreSidebarItemProps) {
  const [handleHovered, setHandleHovered] = useState(false);
  const [tipVisible, setTipVisible] = useState(false);
  const [tipPos, setTipPos] = useState<{ top: number; left: number } | null>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  const trailingRef = useRef<HTMLSpanElement>(null);
  const showTimerRef = useRef<ReturnType<typeof window.setTimeout> | null>(null);
  const pointerRef = useRef<{ x: number; y: number } | null>(null);
  const hasHoverIcon = GENRE_HOVER_ICON_SLUGS.has(iconSlug);
  const isPrefadedIcon = PREFADED_GENRE_ICON_SLUGS.has(iconSlug);

  const clearShowTimer = useCallback(() => {
    if (showTimerRef.current !== null) {
      window.clearTimeout(showTimerRef.current);
      showTimerRef.current = null;
    }
  }, []);

  useEffect(() => () => clearShowTimer(), [clearShowTimer]);

  useEffect(() => {
    if (!tipVisible) return;
    const hide = () => setTipVisible(false);
    document.addEventListener('scroll', hide, true);
    return () => document.removeEventListener('scroll', hide, true);
  }, [tipVisible]);

  const rememberPointer = useCallback((event: React.MouseEvent) => {
    pointerRef.current = { x: event.clientX, y: event.clientY };
  }, []);

  const handleRowEnter = useCallback((event: React.MouseEvent) => {
    if (!hoverNote) return;
    rememberPointer(event);
    clearShowTimer();
    showTimerRef.current = window.setTimeout(() => {
      showTimerRef.current = null;
      const trailing = trailingRef.current;
      if (trailing) {
        const rect = trailing.getBoundingClientRect();
        setTipPos({ top: rect.top + rect.height / 2, left: rect.right + 12 });
        setTipVisible(true);
        return;
      }
      const pointer = pointerRef.current;
      if (!pointer) return;
      setTipPos({ top: pointer.y, left: pointer.x + 12 });
      setTipVisible(true);
    }, 500);
  }, [clearShowTimer, hoverNote, rememberPointer]);

  const handleRowLeave = useCallback(() => {
    clearShowTimer();
    setTipVisible(false);
  }, [clearShowTimer]);

  return (
    <div
      ref={rootRef}
      onMouseEnter={handleRowEnter}
      onMouseMove={hoverNote ? rememberPointer : undefined}
      onMouseLeave={handleRowLeave}
      className={`group/genreitem relative grid h-9 w-[203px] min-w-0 items-center rounded-md before:pointer-events-none before:absolute before:inset-y-0 before:left-[5px] before:w-[198px] before:rounded-md before:transition-opacity ${
        isDragging && !isInert ? 'opacity-50' : ''
      } ${
        locked
          ? 'before:opacity-0'
          : active
          ? 'before:bg-[#EB9692]/20 before:opacity-100'
          : 'before:bg-white/5 before:opacity-0 hover:before:opacity-100'
      }`}
      style={{
        gridTemplateColumns: locked
          ? 'minmax(0, 1fr)'
          : `minmax(0, 1fr) ${GENRE_SIDEBAR_HANDLE_HIT_AREA_PX}px ${GENRE_SIDEBAR_SCROLLBAR_GUTTER}`,
      }}
    >
      <button
        type="button"
        onClick={(event) => {
          if (locked) {
            event.preventDefault();
            return;
          }
          onClick();
        }}
        aria-disabled={locked || undefined}
        className={`relative z-10 col-start-1 flex h-full min-w-0 items-center pl-3 pr-0 py-0 text-left text-[13px] transition-colors ${
          locked
            ? `${isInert ? 'font-medium text-white/15' : 'font-medium text-white/70'} cursor-default`
            : isInert
            ? `${active ? 'font-bold' : 'font-medium'} text-white/15`
            : active
              ? 'font-bold text-white'
              : 'font-medium text-white/70 group-hover/genreitem:text-white'
        }`}
      >
        {/* Preview 锁定行保持普通图标：不挂 hover 资源，悬停也不改透明度。 */}
        <span className="relative mr-[10px] h-[20px] w-[20px] shrink-0">
          <img
            draggable={false}
            src={`/icons/${iconSlug}.svg`}
            alt=""
            width={20}
            height={20}
            className={`pointer-events-none h-[20px] w-[20px] ${locked ? '' : 'transition-opacity'} ${
              isInert
                ? isPrefadedIcon ? 'opacity-[0.375]' : 'opacity-15'
                : locked
                  ? hasHoverIcon || isPrefadedIcon
                    ? 'opacity-100'
                    : 'opacity-40'
                  : hasHoverIcon
                    ? active ? 'opacity-0' : 'opacity-100 group-hover/genreitem:opacity-0'
                    : active || isPrefadedIcon
                      ? 'opacity-100'
                      : 'opacity-40 group-hover/genreitem:opacity-100'
            }`}
            decoding="async"
            aria-hidden
          />
          {hasHoverIcon && !isInert && !locked ? (
            <img
              draggable={false}
              src={`/icons/${iconSlug}-hover.svg`}
              alt=""
              width={20}
              height={20}
              className={`pointer-events-none absolute inset-0 h-[20px] w-[20px] transition-opacity ${
                active ? 'opacity-100' : 'opacity-0 group-hover/genreitem:opacity-100'
              }`}
              decoding="async"
              aria-hidden
            />
          ) : null}
        </span>
        <span className={`min-w-0 flex-1 truncate ${trailingLabel ? 'pr-16' : ''}`}>{label}</span>
        {trailingLabel ? (
          <span
            ref={trailingRef}
            className="pointer-events-none absolute right-6 top-1/2 -translate-y-1/2 tabular-nums"
          >
            {trailingLabel}
          </span>
        ) : null}
        {active && count !== undefined ? <span className="ml-1.5 mr-[-5px] shrink-0">{count}</span> : null}
      </button>

      {locked ? null : (
      <span
        role="button"
        tabIndex={-1}
        aria-label={`Reorder ${label}`}
        className={`relative z-10 col-start-2 flex h-8 w-8 shrink-0 -translate-x-[3px] touch-none select-none items-center justify-end justify-self-end opacity-0 transition-opacity group-hover/genreitem:opacity-100 ${
          handleHovered || isDragging ? 'opacity-100' : ''
        } ${handleHovered || isDragging ? 'cursor-grab' : 'cursor-default'} active:cursor-grabbing`}
        onPointerDown={onHandlePointerDown}
        onMouseEnter={() => setHandleHovered(true)}
        onMouseLeave={() => setHandleHovered(false)}
      >
        <img
          draggable={false}
          src="/icons/drag-handel.svg"
          alt=""
          width={16}
          height={16}
          className={`pointer-events-none h-4 w-4 object-contain transition-opacity ${
            handleHovered || isDragging ? 'opacity-100' : 'opacity-40'
          }`}
          decoding="async"
          aria-hidden
        />
      </span>
      )}
      {tipVisible && tipPos && hoverNote
        ? createPortal(
            <span
              role="tooltip"
              className="pointer-events-none fixed z-[80] -translate-y-1/2 whitespace-nowrap rounded-md border border-white/15 bg-zinc-950/95 px-2 py-1 text-[11px] font-medium text-white shadow-md"
              style={{ top: tipPos.top, left: tipPos.left }}
            >
              {hoverNote}
            </span>,
            document.body,
          )
        : null}
    </div>
  );
}

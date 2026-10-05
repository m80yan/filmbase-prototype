import React, { useState } from 'react';

/** 拖拽手柄 32px 命中区；图标仍通过内部对齐与 GENRE 标题 chevron 保持同列。 */
const GENRE_SIDEBAR_HANDLE_HIT_AREA_PX = 32;
/** 侧栏滚动区为 scrollbar gutter 预留的空间；继承 `.filmbase-scrollbar` 的 8px 配置。 */
const GENRE_SIDEBAR_SCROLLBAR_GUTTER = 'var(--filmbase-scrollbar-gutter, 8px)';
const PREFADED_GENRE_ICON_SLUGS = new Set([
  'adventure', 'comedy', 'fantasy', 'horror', 'lasso', 'music', 'mystery', 'romance', 'sci-fi',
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
}: GenreSidebarItemProps) {
  const [handleHovered, setHandleHovered] = useState(false);
  const hasHoverIcon = GENRE_HOVER_ICON_SLUGS.has(iconSlug);
  const isPrefadedIcon = PREFADED_GENRE_ICON_SLUGS.has(iconSlug);

  return (
    <div
      className={`group/genreitem relative grid h-9 w-[203px] min-w-0 items-center rounded-md before:pointer-events-none before:absolute before:inset-y-0 before:left-[5px] before:w-[198px] before:rounded-md before:transition-opacity ${
        isDragging && !isInert ? 'opacity-50' : ''
      } ${
        active
          ? 'before:bg-[#EB9692]/20 before:opacity-100'
          : 'before:bg-white/5 before:opacity-0 hover:before:opacity-100'
      }`}
      style={{
        gridTemplateColumns: `minmax(0, 1fr) ${GENRE_SIDEBAR_HANDLE_HIT_AREA_PX}px ${GENRE_SIDEBAR_SCROLLBAR_GUTTER}`,
      }}
    >
      <button
        type="button"
        onClick={onClick}
        className={`relative z-10 col-start-1 flex h-full min-w-0 items-center pl-3 pr-0 py-0 text-left text-[13px] transition-colors ${
          isInert
            ? `${active ? 'font-bold' : 'font-medium'} text-white/15`
            : active
              ? 'font-bold text-white'
              : 'font-medium text-white/70 group-hover/genreitem:text-white'
        }`}
      >
        <span className="relative mr-[10px] h-[20px] w-[20px] shrink-0">
          <img
            draggable={false}
            src={`/icons/${iconSlug}.svg`}
            alt=""
            width={20}
            height={20}
            className={`pointer-events-none h-[20px] w-[20px] transition-opacity ${
              isInert
                ? isPrefadedIcon ? 'opacity-[0.375]' : 'opacity-15'
                : hasHoverIcon
                  ? active ? 'opacity-0' : 'opacity-100 group-hover/genreitem:opacity-0'
                  : active || isPrefadedIcon
                    ? 'opacity-100'
                    : 'opacity-40 group-hover/genreitem:opacity-100'
            }`}
            decoding="async"
            aria-hidden
          />
          {hasHoverIcon && !isInert ? (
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
        <span className="min-w-0 flex-1 truncate">{label}</span>
        {active && count !== undefined ? <span className="ml-1.5 mr-[-5px] shrink-0">{count}</span> : null}
      </button>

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
    </div>
  );
}

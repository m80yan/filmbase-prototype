import React from 'react';

/** 与 `MY RATING` 标题行同宽，三行共用一段 shimmer 扫光。 */
export const SIDEBAR_SECTION_LABEL_SHIMMER_WIDTH_PX = 92;

type SidebarSectionLabelShimmerProps = {
  /** 区块标题文案，例如 `GENRE`。 */
  label: string;
};

/**
 * 加载期内侧栏筛选标题 shimmer（渐变来自 Figma 标注）。
 *
 * @param props 标题文案
 */
export function SidebarSectionLabelShimmer({ label }: SidebarSectionLabelShimmerProps) {
  return (
    <span
      className="inline-flex h-6 items-center"
      style={{ width: SIDEBAR_SECTION_LABEL_SHIMMER_WIDTH_PX }}
    >
      <span className="filmbase-sidebar-label-shimmer truncate text-[12px] font-bold uppercase tracking-wider">
        {label}
      </span>
    </span>
  );
}
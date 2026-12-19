/**
 * Preview 侧栏缩小版 3D 盒入口。高 72px，3/4 侧面，不自转；hover 放大并显示 tooltip。
 */

import { lazy, Suspense } from 'react';
import type { VhsSleeveRecord } from '../lib/vhsSleeveCatalog';
import { VHS_SIDEBAR_BOX_HEIGHT_PX } from '../lib/vhsViewerControls';

const VhsBoxViewer = lazy(() => import('./VhsBoxViewer'));

/**
 * @param sleeve 当前影片的硬编码封套
 * @param hidden 3D 舞台打开时藏起侧栏小盒，避免两只盒子同时出现
 * @param variant `sidebar` 嵌入侧栏；`floating` 用于侧栏收成 w-0 时的 Preview 舞台兜底入口
 * @param onOpen 点击进入 3D 舞台
 */
export function VhsSidebarEntry({
  sleeve,
  hidden,
  variant = 'sidebar',
  onOpen,
}: {
  sleeve: VhsSleeveRecord;
  hidden: boolean;
  variant?: 'sidebar' | 'floating';
  onOpen: () => void;
}) {
  if (hidden) return null;

  const isFloating = variant === 'floating';

  return (
    <div
      className={
        isFloating
          ? 'flex shrink-0 items-center justify-center rounded-xl border border-white/10 bg-[#1F1F1F]/85 p-2 shadow-lg backdrop-blur-md'
          : 'flex w-full shrink-0 justify-center px-3 pb-3 pt-2'
      }
    >
      <button
        type="button"
        onClick={(event) => {
          event.stopPropagation();
          onOpen();
        }}
        title="View VHS box"
        aria-label="View VHS box"
        data-vhs-entry-placement={variant}
        className="group/vhs relative cursor-pointer border-0 bg-transparent p-0 transition-transform duration-150 ease-out hover:scale-110"
        style={{ height: VHS_SIDEBAR_BOX_HEIGHT_PX, width: VHS_SIDEBAR_BOX_HEIGHT_PX }}
      >
        <span className="pointer-events-none block h-full w-full">
          <Suspense fallback={<span className="block h-full w-full" />}>
            <VhsBoxViewer sleeve={sleeve} mode="sidebar" />
          </Suspense>
        </span>
        <span
          className={`pointer-events-none absolute left-1/2 z-10 -translate-x-1/2 whitespace-nowrap rounded-md border border-white/10 bg-zinc-900/95 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider text-white/90 opacity-0 shadow-md transition-opacity duration-150 group-hover/vhs:opacity-100 ${
            isFloating ? 'bottom-full mb-2' : 'top-full mt-1'
          }`}
        >
          View VHS box
        </span>
      </button>
    </div>
  );
}

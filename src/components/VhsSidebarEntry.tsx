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
 * @param onOpen 点击进入 3D 舞台
 */
export function VhsSidebarEntry({
  sleeve,
  hidden,
  onOpen,
}: {
  sleeve: VhsSleeveRecord;
  hidden: boolean;
  onOpen: () => void;
}) {
  if (hidden) return null;

  return (
    <div className="flex w-full justify-center px-3 pb-3 pt-2">
      <button
        type="button"
        onClick={onOpen}
        title="View VHS box"
        aria-label="View VHS box"
        className="group/vhs relative cursor-pointer border-0 bg-transparent p-0 transition-transform duration-150 ease-out hover:scale-110"
        style={{ height: VHS_SIDEBAR_BOX_HEIGHT_PX, width: VHS_SIDEBAR_BOX_HEIGHT_PX }}
      >
        <span className="pointer-events-none block h-full w-full">
          <Suspense fallback={<span className="block h-full w-full" />}>
            <VhsBoxViewer sleeve={sleeve} mode="sidebar" />
          </Suspense>
        </span>
        <span className="pointer-events-none absolute left-1/2 top-full z-10 mt-1 -translate-x-1/2 whitespace-nowrap rounded-md border border-white/10 bg-zinc-900/95 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider text-white/90 opacity-0 shadow-md transition-opacity duration-150 group-hover/vhs:opacity-100">
          View VHS box
        </span>
      </button>
    </div>
  );
}

/**
 * Preview 侧栏缩小版 3D 盒入口（高 144px，3/4 侧面，不自转；hover 仅在光标右侧显示 hint，距下方黑色 Trailer 区 24px）
 * 及 3D 态侧栏 poster 小图返回锚点（96×144，2:3 比例，点击返回 Preview）。
 * 侧栏收成 w-0 时的浮动兜底入口维持现行 72px。
 */

import { lazy, Suspense, useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import type { VhsSleeveRecord } from '../lib/vhsSleeveCatalog';
import {
  VHS_FLOATING_BOX_HEIGHT_PX,
  VHS_SIDEBAR_BOX_HEIGHT_PX,
} from '../lib/vhsViewerControls';
import { VhsErrorBoundary } from './VhsErrorBoundary';

const VhsBoxViewer = lazy(() => import('./VhsBoxViewer'));

const CURSOR_HINT_OFFSET_X_PX = 14;

/**
 * @param sleeve 当前影片的硬编码封套
 * @param hidden 3D 舞台打开时藏起小盒，避免两只盒子同时出现
 * @param variant `sidebar` 嵌入侧栏（144px、光标右侧 hint、距底 24px）；`floating` 用于侧栏收成 w-0 时的兜底入口（维持 72px）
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
  const [failedSpreadUrl, setFailedSpreadUrl] = useState<string | null>(null);
  const [cursorPos, setCursorPos] = useState<{ x: number; y: number } | null>(null);
  const failed = failedSpreadUrl === sleeve.spreadUrl;

  useEffect(() => {
    setCursorPos(null);
  }, [sleeve.spreadUrl]);

  useEffect(() => {
    if (hidden) setCursorPos(null);
  }, [hidden]);

  if (hidden || failed) return null;

  const isFloating = variant === 'floating';
  const boxSizePx = isFloating ? VHS_FLOATING_BOX_HEIGHT_PX : VHS_SIDEBAR_BOX_HEIGHT_PX;

  return (
    <div
      className={
        isFloating
          ? 'flex shrink-0 items-center justify-center rounded-xl border border-white/10 bg-[#1F1F1F]/85 p-2 shadow-lg backdrop-blur-md'
          : 'flex w-full shrink-0 justify-center px-3 pb-6 pt-2'
      }
    >
      <button
        type="button"
        onClick={(event) => {
          event.stopPropagation();
          setCursorPos(null);
          onOpen();
        }}
        onPointerEnter={
          isFloating
            ? undefined
            : (event) => setCursorPos({ x: event.clientX, y: event.clientY })
        }
        onPointerMove={
          isFloating
            ? undefined
            : (event) => setCursorPos({ x: event.clientX, y: event.clientY })
        }
        onPointerLeave={isFloating ? undefined : () => setCursorPos(null)}
        title={isFloating ? 'View VHS box' : undefined}
        aria-label="View VHS box"
        data-vhs-entry-placement={variant}
        className={
          isFloating
            ? 'group/vhs relative cursor-pointer border-0 bg-transparent p-0 transition-transform duration-150 ease-out hover:scale-110'
            : 'relative cursor-pointer border-0 bg-transparent p-0 outline-none focus-visible:ring-1 focus-visible:ring-white/40'
        }
        style={{ height: boxSizePx, width: boxSizePx }}
      >
        <span className="pointer-events-none block h-full w-full">
          <VhsErrorBoundary
            resetKey={sleeve.spreadUrl}
            onError={() => setFailedSpreadUrl(sleeve.spreadUrl)}
          >
            <Suspense fallback={<span className="block h-full w-full" />}>
              <VhsBoxViewer
                sleeve={sleeve}
                mode="sidebar"
                onFallback={() => setFailedSpreadUrl(sleeve.spreadUrl)}
              />
            </Suspense>
          </VhsErrorBoundary>
        </span>
        {isFloating ? (
          <span className="pointer-events-none absolute bottom-full left-1/2 z-10 mb-2 -translate-x-1/2 whitespace-nowrap rounded-md border border-white/10 bg-zinc-900/95 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider text-white/90 opacity-0 shadow-md transition-opacity duration-150 group-hover/vhs:opacity-100">
            View VHS box
          </span>
        ) : null}
      </button>
      {!isFloating && cursorPos && typeof document !== 'undefined'
        ? createPortal(
            <span
              role="tooltip"
              data-testid="vhs-cursor-hint"
              className="pointer-events-none fixed z-[200] -translate-y-1/2 whitespace-nowrap rounded-md border border-white/10 bg-zinc-900/95 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider text-white/90 shadow-md"
              style={{ left: cursorPos.x + CURSOR_HINT_OFFSET_X_PX, top: cursorPos.y }}
            >
              View VHS box
            </span>,
            document.body,
          )
        : null}
    </div>
  );
}

/**
 * 3D 状态下侧栏原小盒位置展示当前影片的 poster 小图（96×144，2:3 比例参考 Film DNA 节点缩略图），
 * 点击返回普通 Preview。
 */
export function VhsSidebarPosterReturn({
  title,
  posterUrl,
  onReturn,
}: {
  title: string;
  posterUrl: string;
  onReturn: () => void;
}) {
  const [imgFailed, setImgFailed] = useState(false);

  useEffect(() => {
    setImgFailed(false);
  }, [posterUrl]);

  return (
    <div className="flex w-full shrink-0 justify-center px-3 pb-6 pt-2">
      <button
        type="button"
        onClick={(event) => {
          event.stopPropagation();
          onReturn();
        }}
        title="Back to poster preview"
        aria-label="Back to poster preview"
        data-testid="vhs-sidebar-poster-return"
        className="group/vhsposter relative h-[144px] w-[96px] cursor-pointer overflow-hidden rounded-[6px] border border-white/10 bg-zinc-900 p-0 shadow-[0_8px_24px_rgba(0,0,0,0.45)] transition-transform duration-150 ease-out hover:scale-105 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-white/40"
      >
        {posterUrl && !imgFailed ? (
          <img
            src={posterUrl}
            alt={title}
            draggable={false}
            referrerPolicy="no-referrer"
            onError={() => setImgFailed(true)}
            className="pointer-events-none block h-full w-full select-none object-cover"
          />
        ) : (
          <span className="flex h-full w-full items-center justify-center px-2 text-center text-[11px] font-semibold leading-tight text-white/70">
            {title}
          </span>
        )}
      </button>
    </div>
  );
}

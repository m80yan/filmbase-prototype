import React, { useCallback, useEffect, useMemo, useRef, type CSSProperties } from 'react';
import {
  computeLoadingWallColumnGapViewportScale,
  computeLoadingWallLayout,
  type LoadingWallLayout,
} from '../lib/libraryLoadingWallLayout';
import { LIBRARY_LOADING_WALL_TUNING } from '../lib/libraryLoadingWallDebug';
import type { LoadingPosterGlowInteractionPreview } from '../lib/loadingPosterGlowSettings';
import { LoadingWallPosterCell } from './LoadingWallPosterCell';

import type { LibraryLoadingWallPoster } from '../lib/libraryLoadingWallPosters';

export type { LibraryLoadingWallPoster };

type LibraryLoadingWallProps = {
  posters: LibraryLoadingWallPoster[];
  /** Grid 布局盒内宽（列宽之和 + gap，与 probe 一致）。 */
  trackWidthPx: number;
  /** poster track 相对主预览 host 左缘偏移（Grid 左 inset）。 */
  trackMarginLeftPx: number;
  posterSizePx: number;
  className?: string;
  glowCssVars: CSSProperties;
  glowEnabled: boolean;
  glowInteractionPreview: LoadingPosterGlowInteractionPreview;
  /** Notion embed 等 iframe 环境，用于收放列水平间距。 */
  isEmbeddedInIframe?: boolean;
};

const WALL_MOTION = { ...LIBRARY_LOADING_WALL_TUNING, paused: false as const };

/**
 * 打乱并均分到各列，供无缝纵向滚动。
 *
 * @param posters 海报列表
 * @param columnCount 列数
 */
function distributePostersToColumns(
  posters: LibraryLoadingWallPoster[],
  columnCount: number,
): LibraryLoadingWallPoster[][] {
  const shuffled = posters.slice();
  for (let index = shuffled.length - 1; index > 0; index -= 1) {
    const swap = Math.floor(Math.random() * (index + 1));
    const current = shuffled[index]!;
    shuffled[index] = shuffled[swap]!;
    shuffled[swap] = current;
  }
  const columns: LibraryLoadingWallPoster[][] = Array.from({ length: columnCount }, () => []);
  shuffled.forEach((poster, index) => {
    columns[index % columnCount]!.push(poster);
  });
  for (const column of columns) {
    if (column.length === 0) continue;
    column.push(...column.slice(0, Math.min(6, column.length)));
  }
  return columns;
}

/**
 * 单列海报栈高度（双份拼接时的循环周期）。
 *
 * @param layout 布局
 * @param posterCount 列内海报数量（单份）
 */
function columnLoopHeightPx(layout: LoadingWallLayout, posterCount: number): number {
  if (posterCount <= 0) return 0;
  return posterCount * layout.posterHeight + Math.max(0, posterCount - 1) * layout.rowGap;
}

/**
 * 列顶「领头」海报 + 双份循环：错落用 `stagger - scroll`，领头填列顶空带。
 *
 * @param columnPosters 单列海报
 */
function buildColumnTrackPosters(columnPosters: LibraryLoadingWallPoster[]): LibraryLoadingWallPoster[] {
  if (columnPosters.length === 0) return [];
  const lead = columnPosters[columnPosters.length - 1]!;
  return [lead, ...columnPosters, ...columnPosters];
}

/**
 * 将滚动偏移写到各列轨道。
 *
 * @param layout 当前布局
 * @param trackRefs 列轨道 DOM
 * @param offsetRefs 列滚动偏移
 */
function applyColumnTrackTransforms(
  trackRefs: Array<HTMLDivElement | null>,
  offsetRefs: number[],
): void {
  trackRefs.forEach((track, columnIndex) => {
    if (!track) return;
    const scrollPx = offsetRefs[columnIndex] ?? 0;
    track.style.transform = `translate3d(0, ${-scrollPx}px, 0)`;
  });
}

/**
 * 启动 3 秒内的错落海报墙：主列表区无限画布，尺寸/列距与 Grid 一致。
 *
 * @param props 海报源与视口宽 snapshot
 */
export function LibraryLoadingWall({
  posters,
  trackWidthPx,
  trackMarginLeftPx,
  posterSizePx,
  className,
  glowCssVars,
  glowEnabled,
  glowInteractionPreview,
  isEmbeddedInIframe = false,
}: LibraryLoadingWallProps) {
  const debug = WALL_MOTION;
  const baseLayout = useMemo(
    () => computeLoadingWallLayout(trackWidthPx, posterSizePx),
    [trackWidthPx, posterSizePx],
  );
  const columnGapViewportScale = useMemo(
    () => computeLoadingWallColumnGapViewportScale(trackWidthPx, isEmbeddedInIframe),
    [trackWidthPx, isEmbeddedInIframe],
  );

  const layout: LoadingWallLayout = useMemo(
    () => ({
      ...baseLayout,
      columnGap:
        baseLayout.columnGap * debug.columnGapMul * columnGapViewportScale,
      rowGap: baseLayout.rowGap * debug.rowGapMul,
    }),
    [baseLayout, debug.columnGapMul, debug.rowGapMul, columnGapViewportScale],
  );

  const columns = useMemo(
    () => distributePostersToColumns(posters, layout.columnCount),
    [posters, layout.columnCount],
  );

  const trackRefs = useRef<Array<HTMLDivElement | null>>([]);
  const offsetRefs = useRef<number[]>([]);
  const rafRef = useRef<number | null>(null);
  const lastTsRef = useRef<number | null>(null);

  const columnPosterCounts = useMemo(
    () => columns.map((column) => column.length),
    [columns],
  );

  const syncTrackTransforms = useCallback(() => {
    applyColumnTrackTransforms(trackRefs.current, offsetRefs.current);
  }, []);

  useEffect(() => {
    offsetRefs.current = layout.columnTopOffsets.map(() => 0);
    lastTsRef.current = null;
    syncTrackTransforms();

    const animate = (ts: number) => {
      if (!debug.paused) {
        const last = lastTsRef.current ?? ts;
        lastTsRef.current = ts;
        const deltaSec = Math.min(0.05, (ts - last) / 1000);
        const deltaPx = debug.speedPxPerSec * debug.direction * deltaSec;

        layout.columnTopOffsets.forEach((_, columnIndex) => {
          const loopHeight = columnLoopHeightPx(layout, columnPosterCounts[columnIndex] ?? 0);
          if (loopHeight <= 0) return;
          let next = offsetRefs.current[columnIndex]! + deltaPx;
          if (debug.direction > 0) {
            while (next >= loopHeight) next -= loopHeight;
            while (next < 0) next += loopHeight;
          } else {
            while (next <= -loopHeight) next += loopHeight;
            while (next > 0) next -= loopHeight;
          }
          offsetRefs.current[columnIndex] = next;
        });
        applyColumnTrackTransforms(trackRefs.current, offsetRefs.current);
      } else {
        lastTsRef.current = ts;
      }
      rafRef.current = requestAnimationFrame(animate);
    };
    rafRef.current = requestAnimationFrame(animate);
    return () => {
      if (rafRef.current !== null) cancelAnimationFrame(rafRef.current);
      lastTsRef.current = null;
    };
  }, [layout, columnPosterCounts, debug.speedPxPerSec, debug.direction, debug.paused, syncTrackTransforms]);

  const rootClassName = `library-loading-wall absolute inset-0 overflow-hidden bg-black pt-0 ${className ?? ''}`;

  if (posters.length === 0 || trackWidthPx <= 0) {
    return <div className={rootClassName} aria-hidden />;
  }

  return (
      <div
        className={rootClassName}
        style={glowCssVars}
        data-force-glow-hover={glowInteractionPreview === 'hover' ? 'true' : undefined}
        data-testid="library-loading-wall"
        aria-busy
        aria-label="Loading library"
      >
        <div className="relative h-full w-full overflow-visible">
          <div
            className="library-loading-wall__track flex h-full items-start justify-start overflow-visible"
            style={{
              marginLeft: trackMarginLeftPx,
              width: trackWidthPx,
              gap: layout.columnGap,
            }}
          >
            {columns.map((columnPosters, columnIndex) => {
              const staggerPx = layout.columnTopOffsets[columnIndex] ?? 0;
              const capPosterSrc =
                columnPosters[columnPosters.length - 1]?.image ?? columnPosters[0]?.image ?? '';
              return (
              <div
                key={`loading-col-${columnIndex}`}
                className="relative shrink-0 overflow-visible"
                style={{ width: layout.posterWidth }}
              >
                <div
                  ref={(el) => {
                    trackRefs.current[columnIndex] = el;
                    if (el) syncTrackTransforms();
                  }}
                  className="flex flex-col overflow-visible will-change-transform"
                  style={{ gap: layout.rowGap }}
                >
                  {staggerPx > 0.5 && capPosterSrc ? (
                    <div
                      className="relative shrink-0 overflow-hidden bg-[#1F1F1F] shadow-2xl"
                      style={{
                        width: layout.posterWidth,
                        height: staggerPx,
                      }}
                      aria-hidden
                    >
                      <img
                        draggable={false}
                        src={capPosterSrc}
                        alt=""
                        className="absolute bottom-0 left-0 w-full object-cover"
                        style={{ height: layout.posterHeight }}
                        decoding="async"
                      />
                    </div>
                  ) : null}
                  {buildColumnTrackPosters(columnPosters).map((poster, itemIndex) => (
                    <LoadingWallPosterCell
                      key={`${poster.id}-${itemIndex}`}
                      src={poster.image}
                      width={layout.posterWidth}
                      height={layout.posterHeight}
                      glowEnabled={glowEnabled}
                      loading={itemIndex < 6 ? 'eager' : 'lazy'}
                      onImageLoad={syncTrackTransforms}
                    />
                  ))}
                </div>
              </div>
              );
            })}
          </div>
        </div>
      </div>
  );
}
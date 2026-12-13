import React, { forwardRef } from 'react';

type LibraryGridGeometryProbeProps = {
  /** 与 Grid `minmax(posterSize, 1fr)` 一致的下限。 */
  posterSizePx: number;
};

/**
 * 空网格几何 probe：与 Poster Grid 同 `gap` / `minmax` / `pt-12`，不挂载海报。
 */
export const LibraryGridGeometryProbe = forwardRef<
  HTMLDivElement,
  LibraryGridGeometryProbeProps
>(function LibraryGridGeometryProbe({ posterSizePx }, ref) {
  return (
    <div
      ref={ref}
      data-testid="library-grid-geometry-probe"
      aria-hidden
      className="pointer-events-none grid w-full min-w-0 gap-x-6 gap-y-10 pt-12"
      style={{
        gridTemplateColumns: `repeat(auto-fill, minmax(${posterSizePx}px, 1fr))`,
        height: 0,
        overflow: 'hidden',
        visibility: 'hidden',
        margin: 0,
        padding: 0,
        border: 'none',
      }}
    />
  );
});
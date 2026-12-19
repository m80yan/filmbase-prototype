import React, { useEffect, useRef, useState } from 'react';

type LoadingWallPosterCellProps = {
  src: string;
  width: number;
  height: number;
  loading?: 'eager' | 'lazy';
  glowEnabled: boolean;
  onImageLoad?: () => void;
};

/**
 * Loading 墙单张海报：后层模糊副本可溢出槽位；仅前层裁切海报本体。
 *
 * @param props 尺寸、URL 与发光开关
 */
export function LoadingWallPosterCell({
  src,
  width,
  height,
  loading = 'lazy',
  glowEnabled,
  onImageLoad,
}: LoadingWallPosterCellProps) {
  const rootRef = useRef<HTMLDivElement>(null);
  const [isInView, setIsInView] = useState(true);
  const [imageFailed, setImageFailed] = useState(false);

  useEffect(() => {
    setImageFailed(false);
  }, [src]);

  useEffect(() => {
    const root = rootRef.current;
    if (!root || !glowEnabled) {
      setIsInView(false);
      return;
    }
    const io = new IntersectionObserver(
      ([entry]) => {
        setIsInView(entry?.isIntersecting ?? false);
      },
      { root: null, rootMargin: '160px 0px', threshold: 0 },
    );
    io.observe(root);
    return () => io.disconnect();
  }, [glowEnabled]);

  const showGlowLayer = glowEnabled && isInView && !imageFailed && Boolean(src);
  const showImage = Boolean(src) && !imageFailed;

  return (
    <div
      ref={rootRef}
      data-testid="loading-wall-poster-cell"
      className="loading-wall-poster-cell relative shrink-0"
      style={{ width, height }}
    >
      <div className="loading-wall-poster__stack">
        {showGlowLayer ? (
          <img
            draggable={false}
            src={src}
            alt=""
            aria-hidden="true"
            width={width}
            height={height}
            className="loading-wall-poster__glow"
            decoding="async"
          />
        ) : null}
        <div className="loading-wall-poster__front-wrap shadow-2xl bg-[#1F1F1F]">
          {showImage ? (
            <img
              draggable={false}
              src={src}
              alt=""
              width={width}
              height={height}
              className="loading-wall-poster__front h-full w-full object-cover"
              decoding="async"
              loading={loading}
              onLoad={onImageLoad}
              onError={() => {
                setImageFailed(true);
              }}
            />
          ) : null}
        </div>
      </div>
    </div>
  );
}
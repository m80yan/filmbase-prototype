import React, { useLayoutEffect, useRef } from 'react';
import { Film } from 'lucide-react';
import { posterFrameMode } from '../lib/posterFrameState';

type PosterFrameProps = {
  title: string;
  posterUrl: string;
  hasStoragePath: boolean;
  imageFailed: boolean;
  naturalLoaded: boolean;
  isMetadataPending?: boolean;
  imageClassName: string;
  loading?: 'eager' | 'lazy';
  fetchPriority?: 'high' | 'low' | 'auto';
  onLoad: () => void;
  onError: (event: React.SyntheticEvent<HTMLImageElement>) => void;
};

/** 海报载入完成后淡入；与加载层淡出时长一致。 */
const POSTER_REVEAL_MS = 320;

/**
 * 片库海报槽。没有 URL 时显示加载标记；签名或图片失败时显示图标和片名。
 * 位图就绪后保留 reel 动画，并与海报 crossfade（opacity）。
 *
 * @param props 海报地址、失败态和图片事件
 */
export function PosterFrame({
  title,
  posterUrl,
  hasStoragePath,
  imageFailed,
  naturalLoaded,
  isMetadataPending,
  imageClassName,
  loading,
  fetchPriority,
  onLoad,
  onError,
}: PosterFrameProps) {
  const posterImgRef = useRef<HTMLImageElement>(null);
  const mode = posterFrameMode({
    posterUrl,
    hasStoragePath,
    imageFailed,
    isMetadataPending,
  });
  const showImage = mode === 'image';
  const showLoadingLayer = mode === 'loading' || showImage;
  const loadingReelActive = mode === 'loading' || (showImage && !naturalLoaded);
  const loadingLayerOpaque = mode === 'loading' || !naturalLoaded;

  useLayoutEffect(() => {
    if (!showImage) return;
    const img = posterImgRef.current;
    if (!img || naturalLoaded) return;
    if (img.complete && img.naturalWidth > 0) {
      onLoad();
    }
  }, [showImage, naturalLoaded, posterUrl, onLoad]);

  return (
    <>
      {showLoadingLayer ? (
        <div
          className={`poster-frame__loading-shade pointer-events-none absolute inset-0 z-[12] flex items-center justify-center bg-[#1F1F1F] transition-opacity ease-out ${
            loadingLayerOpaque ? 'opacity-100' : 'opacity-0'
          }`}
          style={{ transitionDuration: `${POSTER_REVEAL_MS}ms` }}
          data-testid="poster-loading"
          aria-hidden
        >
          {loadingReelActive ? (
            <div className="relative h-8 w-8 shrink-0">
              <img
                draggable={false}
                src="/icons/library-loading-film-base.svg"
                alt=""
                width={32}
                height={32}
                className="pointer-events-none absolute inset-0 h-full w-full object-contain"
                decoding="async"
              />
              <img
                draggable={false}
                src="/icons/library-loading-reel.svg"
                alt=""
                width={32}
                height={32}
                className="pointer-events-none absolute inset-0 h-full w-full object-contain animate-spin"
                decoding="async"
              />
            </div>
          ) : null}
        </div>
      ) : null}
      {showImage ? (
        <img
          ref={posterImgRef}
          draggable={false}
          data-testid="poster-image"
          src={posterUrl}
          alt={title}
          className={`poster-frame__image transition-opacity ease-out ${imageClassName} ${
            naturalLoaded ? 'opacity-100' : 'opacity-0'
          }`}
          style={{ transitionDuration: `${POSTER_REVEAL_MS}ms` }}
          referrerPolicy="no-referrer"
          loading={loading}
          fetchPriority={fetchPriority}
          decoding="async"
          onLoad={onLoad}
          onError={onError}
        />
      ) : null}
      {mode === 'fallback' ? (
        <div
          className="absolute inset-0 z-0 flex flex-col items-center justify-center gap-2 bg-[#101010] px-2 text-center"
          data-testid="poster-fallback"
        >
          <Film size={32} strokeWidth={1} className="text-white/30" aria-hidden />
          <span className="line-clamp-3 text-[11px] font-medium leading-4 text-white/60">{title}</span>
        </div>
      ) : null}
    </>
  );
}
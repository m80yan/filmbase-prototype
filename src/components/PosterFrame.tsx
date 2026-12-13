import React from 'react';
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
  onError: () => void;
};

/**
 * 片库海报槽。没有 URL 时显示加载标记；签名或图片失败时显示图标和片名。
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
  const mode = posterFrameMode({
    posterUrl,
    hasStoragePath,
    imageFailed,
    isMetadataPending,
  });
  const showLoadingGlyph = mode === 'loading' || (mode === 'image' && !naturalLoaded);

  return (
    <>
      {showLoadingGlyph ? (
        <div
          className="pointer-events-none absolute inset-0 z-[12] flex items-center justify-center bg-[#1F1F1F]"
          data-testid="poster-loading"
          aria-hidden
        >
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
        </div>
      ) : null}
      {mode === 'image' ? (
        <img
          draggable={false}
          data-testid="poster-image"
          src={posterUrl}
          alt={title}
          className={imageClassName}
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

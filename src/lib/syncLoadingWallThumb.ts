import type { SupabaseClient } from '@supabase/supabase-js';
import type { Movie } from '../types';
import {
  LOADING_WALL_MANIFEST_PATH,
  LOADING_WALL_POSTERS_BUCKET,
  LOADING_WALL_THUMB_HEIGHT,
  LOADING_WALL_THUMB_QUALITY,
  LOADING_WALL_THUMB_WIDTH,
  parseLoadingWallManifest,
  thumbPathForCanonical,
  type LoadingWallManifest,
  type LoadingWallManifestItem,
} from './loadingWallThumb';

/**
 * 计算字节 SHA-256 hex。
 *
 * @param bytes 原始字节
 */
async function sha256Hex(bytes: ArrayBuffer): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(digest))
    .map((value) => value.toString(16).padStart(2, '0'))
    .join('');
}

/**
 * 把 canonical 图画成 384×576 WebP 派生图。
 *
 * @param blob canonical 海报
 */
async function renderThumbBlob(blob: Blob): Promise<Blob> {
  const bitmap = await createImageBitmap(blob);
  try {
    const canvas = document.createElement('canvas');
    canvas.width = LOADING_WALL_THUMB_WIDTH;
    canvas.height = LOADING_WALL_THUMB_HEIGHT;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas 2D context was unavailable.');
    const scale = Math.max(
      LOADING_WALL_THUMB_WIDTH / bitmap.width,
      LOADING_WALL_THUMB_HEIGHT / bitmap.height,
    );
    const drawWidth = bitmap.width * scale;
    const drawHeight = bitmap.height * scale;
    const dx = (LOADING_WALL_THUMB_WIDTH - drawWidth) / 2;
    const dy = (LOADING_WALL_THUMB_HEIGHT - drawHeight) / 2;
    ctx.drawImage(bitmap, dx, dy, drawWidth, drawHeight);
    const thumb = await new Promise<Blob | null>((resolve) => {
      canvas.toBlob(resolve, 'image/webp', LOADING_WALL_THUMB_QUALITY);
    });
    if (!thumb || thumb.size < 1) throw new Error('Failed to encode loading wall thumbnail.');
    return thumb;
  } finally {
    bitmap.close();
  }
}

/**
 * 读取当前 manifest；没有或损坏时返回空清单。
 *
 * @param supabase 客户端
 */
async function readManifestOrEmpty(supabase: SupabaseClient): Promise<LoadingWallManifest> {
  const { data, error } = await supabase.storage
    .from(LOADING_WALL_POSTERS_BUCKET)
    .download(LOADING_WALL_MANIFEST_PATH);
  if (error || !data) {
    return {
      version: 1,
      generatedAt: '',
      thumbWidth: LOADING_WALL_THUMB_WIDTH,
      thumbHeight: LOADING_WALL_THUMB_HEIGHT,
      format: 'webp',
      itemCount: 0,
      items: [],
    };
  }
  return (
    parseLoadingWallManifest(JSON.parse(await data.text()) as unknown) ?? {
      version: 1,
      generatedAt: '',
      thumbWidth: LOADING_WALL_THUMB_WIDTH,
      thumbHeight: LOADING_WALL_THUMB_HEIGHT,
      format: 'webp',
      itemCount: 0,
      items: [],
    }
  );
}

/**
 * 按当前 canonical 生成或刷新该片 thumb，并写回 manifest。
 * 不改数据库，不改 `poster_url`，不覆盖 canonical 原图。
 *
 * @param supabase 已登录客户端
 * @param movie 已带 canonical 路径的影片
 * @param canonicalBlob 可选，避免再下载一次
 */
export async function syncLoadingWallThumbForMovie(
  supabase: SupabaseClient,
  movie: Pick<Movie, 'id' | 'title' | 'year' | 'posterStoragePath'>,
  canonicalBlob?: Blob,
): Promise<LoadingWallManifestItem> {
  const canonicalPath = movie.posterStoragePath?.trim() ?? '';
  if (!canonicalPath) {
    throw new Error('Cannot sync loading wall thumbnail without poster_storage_path.');
  }

  let blob = canonicalBlob;
  if (!blob) {
    const downloaded = await supabase.storage.from(LOADING_WALL_POSTERS_BUCKET).download(canonicalPath);
    if (downloaded.error) throw downloaded.error;
    if (!downloaded.data || downloaded.data.size < 1) {
      throw new Error('Canonical poster download was empty.');
    }
    blob = downloaded.data;
  }

  const sourceHash = await sha256Hex(await blob.arrayBuffer());
  const sourceVersion = sourceHash.slice(0, 16);
  const thumbPath = thumbPathForCanonical(movie.id, sourceVersion);
  const thumbBlob = await renderThumbBlob(blob);

  const { error: uploadError } = await supabase.storage
    .from(LOADING_WALL_POSTERS_BUCKET)
    .upload(thumbPath, thumbBlob, {
      contentType: 'image/webp',
      upsert: true,
    });
  if (uploadError) throw uploadError;

  const item: LoadingWallManifestItem = {
    id: movie.id,
    imdbId: movie.id,
    title: movie.title,
    year: movie.year,
    canonicalPath,
    thumbPath,
    sourceHash,
    sourceVersion,
    thumbWidth: LOADING_WALL_THUMB_WIDTH,
    thumbHeight: LOADING_WALL_THUMB_HEIGHT,
    thumbBytes: thumbBlob.size,
    format: 'webp',
  };

  const manifest = await readManifestOrEmpty(supabase);
  const items = [...manifest.items.filter((entry) => entry.id !== movie.id), item].sort((a, b) =>
    a.id.localeCompare(b.id),
  );
  const nextManifest: LoadingWallManifest = {
    version: 1,
    generatedAt: new Date().toISOString(),
    thumbWidth: LOADING_WALL_THUMB_WIDTH,
    thumbHeight: LOADING_WALL_THUMB_HEIGHT,
    format: 'webp',
    itemCount: items.length,
    items,
  };
  const body = new Blob([`${JSON.stringify(nextManifest, null, 2)}\n`], { type: 'application/json' });
  const { error: manifestError } = await supabase.storage
    .from(LOADING_WALL_POSTERS_BUCKET)
    .upload(LOADING_WALL_MANIFEST_PATH, body, {
      contentType: 'application/json',
      upsert: true,
    });
  if (manifestError) throw manifestError;
  return item;
}

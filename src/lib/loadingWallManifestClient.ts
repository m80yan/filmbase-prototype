import type { SupabaseClient } from '@supabase/supabase-js';
import { signPosterStoragePaths } from './filmbaseSupabase';
import type { LibraryLoadingWallPoster } from './libraryLoadingWallPosters';
import { ensureAnonymousSession, getSupabaseClient } from './supabaseClient';
import {
  LOADING_WALL_MANIFEST_PATH,
  LOADING_WALL_POSTERS_BUCKET,
  parseLoadingWallManifest,
  shuffleLoadingWallItems,
  type LoadingWallManifest,
  type LoadingWallManifestItem,
} from './loadingWallThumb';

let manifestPoolPromise: Promise<LoadingWallManifestItem[]> | null = null;

/**
 * 应用启动最早时机预取 manifest 随机池。与片库查询并行，不签名、不拉 thumb 文件。
 */
export function prefetchLoadingWallManifestPool(): Promise<LoadingWallManifestItem[]> {
  if (!manifestPoolPromise) {
    manifestPoolPromise = (async () => {
      const supabase = getSupabaseClient();
      await ensureAnonymousSession(supabase);
      return loadLoadingWallManifestPool(supabase);
    })().catch((error) => {
      manifestPoolPromise = null;
      throw error;
    });
  }
  return manifestPoolPromise;
}

/**
 * 下载 loading wall manifest。失败时抛错，由调用方回退 posterUrl 建墙。
 *
 * @param supabase 已创建的客户端
 */
export async function downloadLoadingWallManifest(
  supabase: SupabaseClient,
): Promise<LoadingWallManifest> {
  const { data, error } = await supabase.storage
    .from(LOADING_WALL_POSTERS_BUCKET)
    .download(LOADING_WALL_MANIFEST_PATH);
  if (error) throw error;
  if (!data) throw new Error('Loading wall manifest was empty.');
  const parsed = parseLoadingWallManifest(JSON.parse(await data.text()) as unknown);
  if (!parsed) throw new Error('Loading wall manifest was invalid.');
  return parsed;
}

/**
 * 拉取 manifest 并打乱成 99 部随机池。只返回路径元数据，不签名、不请求 thumb 文件。
 *
 * @param supabase 已登录客户端
 */
export async function loadLoadingWallManifestPool(
  supabase: SupabaseClient,
): Promise<LoadingWallManifestItem[]> {
  const manifest = await downloadLoadingWallManifest(supabase);
  if (manifest.items.length === 0) {
    throw new Error('Loading wall manifest had no thumbnails.');
  }
  return shuffleLoadingWallItems(manifest.items);
}

/**
 * 只为本轮墙面格子签名 thumb。不包含 canonical 原图，也不签未入选的池内条目。
 *
 * @param supabase 已登录客户端
 * @param items 本轮抽中的清单条目
 */
export async function signLoadingWallThumbPosters(
  supabase: SupabaseClient,
  items: readonly LoadingWallManifestItem[],
): Promise<LibraryLoadingWallPoster[]> {
  const signed = await signPosterStoragePaths(
    supabase,
    items.map((item) => item.thumbPath),
  );
  const posters: LibraryLoadingWallPoster[] = [];
  for (const item of items) {
    const image = signed.get(item.thumbPath)?.trim() ?? '';
    if (!image) continue;
    posters.push({ id: item.id, image });
  }
  if (posters.length === 0) {
    throw new Error('Loading wall round had no signed thumbnails.');
  }
  return posters;
}

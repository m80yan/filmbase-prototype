import type { SupabaseClient } from '@supabase/supabase-js';
import { signPosterStoragePaths } from './filmbaseSupabase';
import type { LibraryLoadingWallPoster } from './libraryLoadingWallPosters';
import {
  LOADING_WALL_MANIFEST_PATH,
  LOADING_WALL_POSTERS_BUCKET,
  parseLoadingWallManifest,
  shuffleLoadingWallItems,
  type LoadingWallManifest,
} from './loadingWallThumb';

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
 * 拉取 manifest，签名全部 thumb，并打乱成 loading 墙随机池。
 * 只返回 thumb 地址，不包含 canonical 原图。
 *
 * @param supabase 已登录客户端
 */
export async function loadLoadingWallThumbPosters(
  supabase: SupabaseClient,
): Promise<LibraryLoadingWallPoster[]> {
  const manifest = await downloadLoadingWallManifest(supabase);
  const signed = await signPosterStoragePaths(
    supabase,
    manifest.items.map((item) => item.thumbPath),
  );
  const posters: LibraryLoadingWallPoster[] = [];
  for (const item of manifest.items) {
    const image = signed.get(item.thumbPath)?.trim() ?? '';
    if (!image) continue;
    posters.push({ id: item.id, image });
  }
  if (posters.length === 0) {
    throw new Error('Loading wall manifest had no signed thumbnails.');
  }
  return shuffleLoadingWallItems(posters);
}

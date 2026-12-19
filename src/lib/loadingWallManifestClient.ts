import type { LibraryLoadingWallPoster } from './libraryLoadingWallPosters';
import { posterPublicUrl } from './posterPublicUrl';
import {
  LOADING_WALL_MANIFEST_PATH,
  parseLoadingWallManifest,
  shuffleLoadingWallItems,
  type LoadingWallManifest,
  type LoadingWallManifestItem,
} from './loadingWallThumb';

let manifestPoolPromise: Promise<LoadingWallManifestItem[]> | null = null;

/**
 * 应用启动最早时机预取 manifest 随机池。与片库查询并行，不登录、不签名、不拉 thumb 文件。
 */
export function prefetchLoadingWallManifestPool(): Promise<LoadingWallManifestItem[]> {
  if (!manifestPoolPromise) {
    manifestPoolPromise = loadLoadingWallManifestPool().catch((error) => {
      manifestPoolPromise = null;
      throw error;
    });
  }
  return manifestPoolPromise;
}

/**
 * 从公开 URL 下载 loading wall manifest。失败时抛错，由调用方回退 posterUrl 建墙。
 */
export async function downloadLoadingWallManifest(): Promise<LoadingWallManifest> {
  const manifestUrl = posterPublicUrl(LOADING_WALL_MANIFEST_PATH);
  if (!manifestUrl) throw new Error('Loading wall manifest public URL was empty.');
  const response = await fetch(manifestUrl);
  if (!response.ok) {
    throw new Error(`Loading wall manifest request failed (${response.status}).`);
  }
  const parsed = parseLoadingWallManifest(JSON.parse(await response.text()) as unknown);
  if (!parsed) throw new Error('Loading wall manifest was invalid.');
  return parsed;
}

/**
 * 拉取 manifest 并打乱成 99 部随机池。只返回路径元数据，不请求 thumb 文件。
 */
export async function loadLoadingWallManifestPool(): Promise<LoadingWallManifestItem[]> {
  const manifest = await downloadLoadingWallManifest();
  if (manifest.items.length === 0) {
    throw new Error('Loading wall manifest had no thumbnails.');
  }
  return shuffleLoadingWallItems(manifest.items);
}

/**
 * 只为本轮墙面格子生成公开 thumb URL。不包含 canonical 原图，也不包含未入选的池内条目。
 *
 * @param items 本轮抽中的清单条目
 */
export function publicLoadingWallThumbPosters(
  items: readonly LoadingWallManifestItem[],
): LibraryLoadingWallPoster[] {
  const posters: LibraryLoadingWallPoster[] = [];
  for (const item of items) {
    const image = posterPublicUrl(item.thumbPath).trim();
    if (!image) continue;
    posters.push({ id: item.id, image });
  }
  if (posters.length === 0) {
    throw new Error('Loading wall round had no public thumbnails.');
  }
  return posters;
}

/** Loading wall 派生缩略图尺寸，与批处理脚本一致。 */
export const LOADING_WALL_THUMB_WIDTH = 456;
export const LOADING_WALL_THUMB_HEIGHT = 684;
export const LOADING_WALL_THUMB_QUALITY = 0.78;
export const LOADING_WALL_MANIFEST_PATH = 'shared/loading-wall-manifest.json';
export const LOADING_WALL_POSTERS_BUCKET = 'filmbase-posters';

export type LoadingWallManifestItem = {
  id: string;
  imdbId: string;
  title: string;
  year: number;
  canonicalPath: string;
  thumbPath: string;
  sourceHash: string;
  sourceVersion: string;
  thumbWidth: number;
  thumbHeight: number;
  thumbBytes: number;
  format: string;
};

export type LoadingWallManifest = {
  version: number;
  generatedAt: string;
  thumbWidth: number;
  thumbHeight: number;
  format: string;
  itemCount: number;
  items: LoadingWallManifestItem[];
};

/**
 * 派生缩略图一律放在 `shared/{movieId}/`，文件名带 sourceVersion。
 * canonical 即使在用户目录，loading 墙仍读共享派生图。
 *
 * @param movieId 影片 id
 * @param sourceVersion canonical hash 前 16 位
 */
export function thumbPathForCanonical(movieId: string, sourceVersion: string): string {
  const id = movieId.trim();
  return `shared/${id}/poster-thumb-${LOADING_WALL_THUMB_WIDTH}x${LOADING_WALL_THUMB_HEIGHT}-${sourceVersion}.webp`;
}

/**
 * 校验并收成 loading manifest。缺字段的条目丢弃。
 *
 * @param raw 下载到的 JSON
 */
export function parseLoadingWallManifest(raw: unknown): LoadingWallManifest | null {
  if (!raw || typeof raw !== 'object') return null;
  const record = raw as Record<string, unknown>;
  if (!Array.isArray(record.items)) return null;
  const items: LoadingWallManifestItem[] = [];
  for (const entry of record.items) {
    if (!entry || typeof entry !== 'object') continue;
    const item = entry as Record<string, unknown>;
    const id = typeof item.id === 'string' ? item.id.trim() : '';
    const canonicalPath = typeof item.canonicalPath === 'string' ? item.canonicalPath.trim() : '';
    const thumbPath = typeof item.thumbPath === 'string' ? item.thumbPath.trim() : '';
    const sourceHash = typeof item.sourceHash === 'string' ? item.sourceHash.trim() : '';
    const sourceVersion = typeof item.sourceVersion === 'string' ? item.sourceVersion.trim() : '';
    if (!id || !canonicalPath || !thumbPath || !sourceHash || !sourceVersion) continue;
    if (!thumbPath.includes(`-${sourceVersion}.webp`)) continue;
    items.push({
      id,
      imdbId: typeof item.imdbId === 'string' && item.imdbId.trim() ? item.imdbId.trim() : id,
      title: typeof item.title === 'string' ? item.title : id,
      year: typeof item.year === 'number' ? item.year : 0,
      canonicalPath,
      thumbPath,
      sourceHash,
      sourceVersion,
      thumbWidth: typeof item.thumbWidth === 'number' ? item.thumbWidth : LOADING_WALL_THUMB_WIDTH,
      thumbHeight: typeof item.thumbHeight === 'number' ? item.thumbHeight : LOADING_WALL_THUMB_HEIGHT,
      thumbBytes: typeof item.thumbBytes === 'number' ? item.thumbBytes : 0,
      format: typeof item.format === 'string' ? item.format : 'webp',
    });
  }
  if (items.length === 0) return null;
  return {
    version: typeof record.version === 'number' ? record.version : 1,
    generatedAt: typeof record.generatedAt === 'string' ? record.generatedAt : '',
    thumbWidth: typeof record.thumbWidth === 'number' ? record.thumbWidth : LOADING_WALL_THUMB_WIDTH,
    thumbHeight: typeof record.thumbHeight === 'number' ? record.thumbHeight : LOADING_WALL_THUMB_HEIGHT,
    format: typeof record.format === 'string' ? record.format : 'webp',
    itemCount: items.length,
    items,
  };
}

/** 可见行之外再预取的行数，对应「至多下一批」。 */
export const LOADING_WALL_PREFETCH_ROWS = 1;

/**
 * 按当前墙面几何计算本轮要请求的独立格子数：可见行 + 至多一行预取。
 *
 * @param columnCount 列数
 * @param posterHeight 海报高度
 * @param rowGap 行距
 * @param columnTopOffsets 各列顶部错落
 * @param viewportHeightPx 墙面可视高度
 */
export function countLoadingWallThumbSlots(
  columnCount: number,
  posterHeight: number,
  rowGap: number,
  columnTopOffsets: readonly number[],
  viewportHeightPx: number,
): number {
  if (columnCount <= 0 || posterHeight <= 0 || viewportHeightPx <= 0) return 0;
  const rowStride = posterHeight + Math.max(0, rowGap);
  const maxStagger = columnTopOffsets.reduce((max, offset) => Math.max(max, offset), 0);
  const visibleRows = Math.max(1, Math.ceil((viewportHeightPx + maxStagger) / rowStride) + 1);
  return columnCount * (visibleRows + LOADING_WALL_PREFETCH_ROWS);
}

/**
 * 从已打乱的 99 部随机池取出本轮墙面格子。池仍覆盖全库，只请求抽中的格子。
 *
 * @param pool 已打乱的清单
 * @param slotCount 本轮格子数
 */
export function selectLoadingWallRoundItems<T>(pool: readonly T[], slotCount: number): T[] {
  if (slotCount <= 0 || pool.length === 0) return [];
  return pool.slice(0, Math.min(slotCount, pool.length));
}

/**
 * 打乱 loading 随机池。每次进入加载态重新抽。
 *
 * @param items 清单条目
 */
export function shuffleLoadingWallItems<T>(items: readonly T[]): T[] {
  const next = items.slice();
  for (let index = next.length - 1; index > 0; index -= 1) {
    const swap = Math.floor(Math.random() * (index + 1));
    const current = next[index]!;
    next[index] = next[swap]!;
    next[swap] = current;
  }
  return next;
}

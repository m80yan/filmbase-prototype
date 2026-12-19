import type { Movie } from '../types';

/**
 * 与 Grid/List 现行搜索同一条规则：片名大小写不敏感的子串匹配。
 *
 * @param title 片名
 * @param query 搜索词
 */
export function movieTitleMatchesLibrarySearch(title: string, query: string): boolean {
  return title.toLowerCase().includes(query.toLowerCase());
}

/**
 * 在已加载片库上做本地片名匹配。空词返回空数组，不发网络请求。
 *
 * @param movies 已加载片库
 * @param query 搜索词
 */
export function filterMoviesByLibraryTitleSearch(
  movies: readonly Movie[],
  query: string,
): Movie[] {
  if (!query) return [];
  return movies.filter((movie) => movieTitleMatchesLibrarySearch(movie.title, query));
}

/**
 * 结果高亮上下移动。没有结果时返回 `-1`；有结果时在两端循环。
 *
 * @param current 当前高亮下标
 * @param delta `1` 向下，`-1` 向上
 * @param length 结果条数
 */
export function nextPreviewSearchHighlightIndex(
  current: number,
  delta: number,
  length: number,
): number {
  if (length <= 0) return -1;
  if (current < 0 || current >= length) return delta >= 0 ? 0 : length - 1;
  return (current + delta + length) % length;
}

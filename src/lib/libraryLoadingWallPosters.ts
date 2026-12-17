import type { Movie } from '../types';
import { shuffleLoadingPosters } from '../components/LibraryLoadingShowcase';

/** 加载墙单张海报（与 Grid `posterUrl` 同源）。 */
export type LibraryLoadingWallPoster = {
  id: string;
  image: string;
};

/**
 * 与 Grid/List 同源：使用片库 `posterUrl`（含签名后的地址）。
 *
 * @param movies 当前片单
 */
export function buildLoadingWallPostersFromMovies(movies: readonly Movie[]): LibraryLoadingWallPoster[] {
  const candidates: LibraryLoadingWallPoster[] = [];
  for (const movie of movies) {
    const image = movie.posterUrl?.trim() ?? '';
    if (!image) continue;
    candidates.push({ id: movie.id, image });
  }
  if (candidates.length === 0) return [];
  return shuffleLoadingPosters(candidates);
}

/**
 * 片单或海报 URL 变化时用于避免无意义重洗。
 *
 * @param movies 片单
 */
export function loadingWallPostersShuffleKey(movies: readonly Movie[]): string {
  return movies
    .map((movie) => `${movie.id}:${movie.posterUrl?.trim() ?? ''}`)
    .join('|');
}

/**
 * 本次 loading 的海报墙只取第一份非空片单。
 * 已经冻结后，片库到达或签名地址写回都返回 null，调用方不得换图、不得重洗。
 *
 * @param alreadyFrozen 这次 loading 是否已经画出过海报墙
 * @param movies 当前片单
 */
export function selectLoadingWallPosters(
  alreadyFrozen: boolean,
  movies: readonly Movie[],
): LibraryLoadingWallPoster[] | null {
  if (alreadyFrozen) return null;
  const posters = buildLoadingWallPostersFromMovies(movies);
  if (posters.length === 0) return null;
  return posters;
}
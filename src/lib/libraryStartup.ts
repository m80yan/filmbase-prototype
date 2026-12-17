import type { Movie } from '../types';

/** 加载页固定停留时间。数据先到也不提前退出。 */
export const LIBRARY_STARTUP_BLOCK_BUDGET_MS = 3000;

const CACHE_KEY = 'filmbase_public_library_cache_v1';

/** 详情字段不进首屏缓存，避免把 plot / cast 重新写回首屏载荷。 */
const DETAIL_CACHE_KEYS = [
  'plot',
  'writer',
  'tagline',
  'releaseDate',
  'countryOfOrigin',
  'alsoKnownAs',
  'productionCompanies',
  'boxOffice',
  'castDetails',
] as const;

export type StartupLibrarySource = 'live' | 'cache' | 'seed';

/**
 * 首屏该显示哪一份片单。
 * 共享库未返回时立刻用缓存或 seed，超过预算仍未返回则给出诚实说明。
 *
 * @param input 已经过的时间、预算、实时结果、缓存和 seed
 */
export function decideStartupView(input: {
  elapsedMs: number;
  budgetMs: number;
  liveMovies: Movie[] | null;
  cachedMovies: Movie[] | null;
  seedMovies: Movie[];
}): { movies: Movie[]; notice: string | null; source: StartupLibrarySource } {
  if (input.liveMovies && input.liveMovies.length > 0) {
    return { movies: input.liveMovies, notice: null, source: 'live' };
  }

  const cached = input.cachedMovies && input.cachedMovies.length > 0 ? input.cachedMovies : null;
  const movies = cached ?? input.seedMovies;
  const source: StartupLibrarySource = cached ? 'cache' : 'seed';

  if (input.liveMovies && input.liveMovies.length === 0) {
    return {
      movies,
      notice: 'Shared library is empty. Showing local films.',
      source,
    };
  }

  if (input.elapsedMs >= input.budgetMs) {
    return {
      movies,
      notice: cached
        ? 'Shared library is slow. Showing the saved copy.'
        : 'Shared library is slow. Showing local films.',
      source,
    };
  }

  return {
    movies,
    notice: cached
      ? 'Showing saved library while the shared library refreshes.'
      : 'Showing local films until the shared library responds.',
    source,
  };
}

/**
 * 加载页是否该退出。未满固定时长时继续显示，即使共享库已经返回或已经失败。
 *
 * @param input 已经过的时间、实时结果、失败标记、缓存和 seed
 */
export function nextHydrationFrame(input: {
  elapsedMs: number;
  budgetMs: number;
  liveMovies: Movie[] | null;
  loadFailed: boolean;
  cachedMovies: Movie[] | null;
  seedMovies: Movie[];
}): { hydrated: boolean; movies: Movie[] | null; notice: string | null } {
  const live = input.liveMovies && input.liveMovies.length > 0 ? input.liveMovies : null;
  if (input.elapsedMs < input.budgetMs) {
    return { hydrated: false, movies: live, notice: null };
  }
  if (live) {
    return { hydrated: true, movies: live, notice: null };
  }

  const fallback = decideStartupView({
    elapsedMs: input.budgetMs,
    budgetMs: input.budgetMs,
    liveMovies: input.liveMovies,
    cachedMovies: input.cachedMovies,
    seedMovies: input.seedMovies,
  });
  return {
    hydrated: true,
    movies: fallback.movies,
    notice: input.loadFailed
      ? 'Could not connect to shared library. Showing local films.'
      : fallback.notice,
  };
}

/**
 * 签名 URL 会过期，不能当作下次启动的海报地址。
 *
 * @param url 当前海报地址
 */
export function isDurablePosterUrl(url: string | undefined): boolean {
  const trimmed = url?.trim() ?? '';
  if (!trimmed.startsWith('http')) return false;
  if (trimmed.includes('/storage/v1/object/sign/')) return false;
  if (trimmed.includes('picsum.photos')) return false;
  return true;
}

/**
 * 写入本地缓存前去掉详情字段和会过期的签名海报。
 *
 * @param movies 已排序的公共片单
 */
export function moviesForStartupCache(movies: Movie[]): Movie[] {
  return movies.map((movie) => {
    const durablePoster = isDurablePosterUrl(movie.posterUrl)
      ? movie.posterUrl
      : isDurablePosterUrl(movie.posterExternalUrl)
        ? (movie.posterExternalUrl ?? '')
        : '';
    const next: Movie = {
      ...movie,
      posterUrl: durablePoster,
    };
    delete next.posterExternalUrl;
    for (const key of DETAIL_CACHE_KEYS) {
      delete next[key];
    }
    return next;
  });
}

/**
 * 读取上次成功拉到的公共片单。损坏数据当作没有缓存。
 */
export function readCachedPublicLibrary(): Movie[] | null {
  if (typeof localStorage === 'undefined') return null;
  try {
    const raw = localStorage.getItem(CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed) || parsed.length === 0) return null;
    const movies = parsed.filter(
      (item): item is Movie =>
        Boolean(item) &&
        typeof item === 'object' &&
        typeof (item as Movie).id === 'string' &&
        typeof (item as Movie).title === 'string',
    );
    return movies.length > 0 ? movies : null;
  } catch {
    return null;
  }
}

/**
 * 保存首屏片单缓存。写入失败不影响当前画面。
 *
 * @param movies 本次成功拉到的公共片单
 */
export function writeCachedPublicLibrary(movies: Movie[]): void {
  if (typeof localStorage === 'undefined' || movies.length === 0) return;
  try {
    localStorage.setItem(CACHE_KEY, JSON.stringify(moviesForStartupCache(movies)));
  } catch {
    /* 配额不足时继续使用内存中的片单 */
  }
}

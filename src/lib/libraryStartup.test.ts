import { describe, expect, it } from 'vitest';
import { LIBRARY_DETAIL_COLUMN_NAMES, LIBRARY_LIST_COLUMN_NAMES } from './filmbaseSupabase';
import {
  decideStartupView,
  LIBRARY_STARTUP_BLOCK_BUDGET_MS,
  moviesForStartupCache,
  nextHydrationFrame,
} from './libraryStartup';
import type { Movie } from '../types';

/**
 * 测试用的最小影片。
 *
 * @param id 影片 id
 */
function movie(id: string): Movie {
  return {
    id,
    title: id,
    year: 2000,
    genre: [],
    imdbRating: 0,
    rottenTomatoes: 0,
    personalRating: 0,
    posterUrl: '',
    isFavorite: false,
    director: '',
    language: '',
    runtime: '',
    cast: [],
    trailerUrl: '',
  };
}

describe('first-screen column allowlist', () => {
  it('does not select detail columns for the library grid', () => {
    for (const column of LIBRARY_DETAIL_COLUMN_NAMES) {
      expect(LIBRARY_LIST_COLUMN_NAMES).not.toContain(column);
    }
    expect(LIBRARY_LIST_COLUMN_NAMES).toContain('title');
    expect(LIBRARY_LIST_COLUMN_NAMES).toContain('poster_storage_path');
  });
});

describe('loading state exit', () => {
  it('keeps the loading page for the full three seconds even when data is ready', () => {
    const earlyLive = nextHydrationFrame({
      elapsedMs: 200,
      budgetMs: LIBRARY_STARTUP_BLOCK_BUDGET_MS,
      liveMovies: [movie('live')],
      loadFailed: false,
      cachedMovies: null,
      seedMovies: [movie('seed')],
    });
    expect(earlyLive.hydrated).toBe(false);

    const earlyFailure = nextHydrationFrame({
      elapsedMs: 50,
      budgetMs: LIBRARY_STARTUP_BLOCK_BUDGET_MS,
      liveMovies: null,
      loadFailed: true,
      cachedMovies: null,
      seedMovies: [movie('seed')],
    });
    expect(earlyFailure.hydrated).toBe(false);

    const revealed = nextHydrationFrame({
      elapsedMs: 3000,
      budgetMs: LIBRARY_STARTUP_BLOCK_BUDGET_MS,
      liveMovies: [movie('live')],
      loadFailed: false,
      cachedMovies: null,
      seedMovies: [movie('seed')],
    });
    expect(revealed.hydrated).toBe(true);
    expect(revealed.movies?.[0].id).toBe('live');
    expect(revealed.notice).toBeNull();
  });
});

describe('startup fallback budget', () => {
  it('keeps showing cache or seed when the shared library misses the budget', () => {
    const seed = [movie('seed')];
    const cached = [movie('cached')];
    const decision = decideStartupView({
      elapsedMs: LIBRARY_STARTUP_BLOCK_BUDGET_MS,
      budgetMs: LIBRARY_STARTUP_BLOCK_BUDGET_MS,
      liveMovies: null,
      cachedMovies: cached,
      seedMovies: seed,
    });
    expect(decision.source).toBe('cache');
    expect(decision.movies).toEqual(cached);
    expect(decision.notice).toMatch(/saved copy/);
    expect(LIBRARY_STARTUP_BLOCK_BUDGET_MS).toBeLessThanOrEqual(3000);
  });

  it('labels seed data before the budget elapses', () => {
    const decision = decideStartupView({
      elapsedMs: 0,
      budgetMs: LIBRARY_STARTUP_BLOCK_BUDGET_MS,
      liveMovies: null,
      cachedMovies: null,
      seedMovies: [movie('seed')],
    });
    expect(decision.source).toBe('seed');
    expect(decision.notice).toMatch(/local films/);
  });

  it('switches to live movies without a fallback notice', () => {
    const live = [movie('live')];
    const decision = decideStartupView({
      elapsedMs: 50,
      budgetMs: LIBRARY_STARTUP_BLOCK_BUDGET_MS,
      liveMovies: live,
      cachedMovies: [movie('cached')],
      seedMovies: [movie('seed')],
    });
    expect(decision.source).toBe('live');
    expect(decision.notice).toBeNull();
  });

  it('does not cache signed poster urls or detail fields', () => {
    const cached = moviesForStartupCache([
      {
        ...movie('signed'),
        posterUrl: 'https://example.supabase.co/storage/v1/object/sign/filmbase-posters/a?token=1',
        plot: 'secret plot',
        castDetails: [{ name: 'A', character: 'B' }],
      },
    ]);
    expect(cached[0].posterUrl).toBe('');
    expect(cached[0].plot).toBeUndefined();
    expect(cached[0].castDetails).toBeUndefined();
  });

  it('keeps the external poster when the live url is only a signed one', () => {
    const cached = moviesForStartupCache([
      {
        ...movie('signed'),
        posterUrl: 'https://example.supabase.co/storage/v1/object/sign/filmbase-posters/a?token=1',
        posterExternalUrl: 'https://image.tmdb.org/t/p/w500/a.jpg',
      },
    ]);
    expect(cached[0].posterUrl).toBe('https://image.tmdb.org/t/p/w500/a.jpg');
    expect(cached[0].posterExternalUrl).toBeUndefined();
  });
});

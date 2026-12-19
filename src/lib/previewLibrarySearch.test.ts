import { describe, expect, it } from 'vitest';
import type { Movie } from '../types';
import {
  filterMoviesByLibraryTitleSearch,
  movieTitleMatchesLibrarySearch,
  nextPreviewSearchHighlightIndex,
} from './previewLibrarySearch';

/**
 * @param title 片名
 * @param year 年份
 */
function movie(title: string, year: number): Movie {
  return {
    id: title,
    title,
    year,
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

describe('movieTitleMatchesLibrarySearch', () => {
  it('matches a case-insensitive title fragment like Grid search', () => {
    expect(movieTitleMatchesLibrarySearch('Blade Runner', 'blade')).toBe(true);
    expect(movieTitleMatchesLibrarySearch('Blade Runner', 'RUN')).toBe(true);
    expect(movieTitleMatchesLibrarySearch('Blade Runner', 'alien')).toBe(false);
  });
});

describe('filterMoviesByLibraryTitleSearch', () => {
  const library = [movie('Alien', 1979), movie('Aliens', 1986), movie('Heat', 1995)];

  it('returns instant local matches and keeps library order', () => {
    expect(filterMoviesByLibraryTitleSearch(library, 'ali').map((item) => item.title)).toEqual([
      'Alien',
      'Aliens',
    ]);
  });

  it('returns no rows for an empty query', () => {
    expect(filterMoviesByLibraryTitleSearch(library, '')).toEqual([]);
  });

  it('returns an empty list when nothing matches', () => {
    expect(filterMoviesByLibraryTitleSearch(library, 'zzz')).toEqual([]);
  });
});

describe('nextPreviewSearchHighlightIndex', () => {
  it('moves within the result list and wraps', () => {
    expect(nextPreviewSearchHighlightIndex(0, 1, 3)).toBe(1);
    expect(nextPreviewSearchHighlightIndex(2, 1, 3)).toBe(0);
    expect(nextPreviewSearchHighlightIndex(0, -1, 3)).toBe(2);
  });

  it('returns -1 when there are no results', () => {
    expect(nextPreviewSearchHighlightIndex(0, 1, 0)).toBe(-1);
  });
});

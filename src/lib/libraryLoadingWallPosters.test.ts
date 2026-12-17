import { describe, expect, it } from 'vitest';
import { selectLoadingWallPosters } from './libraryLoadingWallPosters';
import type { Movie } from '../types';

/**
 * 测试用的最小影片。
 *
 * @param id 影片 id
 * @param posterUrl 海报地址
 */
function movie(id: string, posterUrl: string): Movie {
  return {
    id,
    title: id,
    year: 2000,
    genre: [],
    imdbRating: 0,
    rottenTomatoes: 0,
    personalRating: 0,
    posterUrl,
    isFavorite: false,
    director: '',
    language: '',
    runtime: '',
    cast: [],
    trailerUrl: '',
  };
}

describe('selectLoadingWallPosters', () => {
  it('builds the first non-empty wall and ignores a later library', () => {
    const seed = [movie('a', 'https://img/a.jpg'), movie('b', 'https://img/b.jpg')];
    const first = selectLoadingWallPosters(false, seed);
    expect(first?.map((poster) => poster.id).sort()).toEqual(['a', 'b']);

    const live = [movie('c', 'https://img/c.jpg'), movie('a', 'https://signed/a.jpg')];
    expect(selectLoadingWallPosters(true, live)).toBeNull();
  });

  it('does not freeze when every poster url is empty', () => {
    expect(selectLoadingWallPosters(false, [movie('a', '')])).toBeNull();
  });
});

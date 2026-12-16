import { describe, expect, it } from 'vitest';
import {
  GENRE_MIX_MOCK_QUERY,
  GENRE_MIX_MOCK_STORAGE_KEY,
  isGenreMixMockEnabled,
  previewGenreRowLabel,
  previewGenreRows,
} from './previewSidebarMorph';

describe('previewGenreRows', () => {
  it('shows names only when genre_mix is absent', () => {
    const rows = previewGenreRows({
      genres: ['Drama', 'Crime'],
      mockEnabled: false,
    });
    expect(rows).toEqual([
      { name: 'Drama', percent: null, estimated: false },
      { name: 'Crime', percent: null, estimated: false },
    ]);
    expect(rows.every((row) => previewGenreRowLabel(row) === row.name)).toBe(true);
  });

  it('sorts genre_mix by weight and renders integer percents', () => {
    const rows = previewGenreRows({
      genres: ['Drama'],
      genreMix: [
        { genre: 'Drama', weight: 45 },
        { genre: 'Thriller', weight: 55 },
      ],
      mockEnabled: false,
    });
    expect(rows.map(previewGenreRowLabel)).toEqual(['Thriller 55%', 'Drama 45%']);
    expect(rows.every((row) => row.estimated)).toBe(true);
  });

  it('treats an all-fraction mix as percents', () => {
    const rows = previewGenreRows({
      genres: [],
      genreMix: [
        { genre: 'Drama', weight: 0.45 },
        { genre: 'Thriller', weight: 0.55 },
      ],
      mockEnabled: false,
    });
    expect(rows.map((row) => row.percent)).toEqual([55, 45]);
  });

  it('builds a descending mock only when enabled and no mix exists', () => {
    const off = previewGenreRows({
      genres: ['Drama', 'Crime'],
      mockEnabled: false,
    });
    expect(off.every((row) => row.percent == null && !row.estimated)).toBe(true);

    const on = previewGenreRows({
      genres: ['Drama', 'Crime'],
      mockEnabled: true,
    });
    expect(on.map((row) => row.percent)).toEqual([65, 35]);
    expect(on.every((row) => row.estimated && (row.percent ?? 0) % 5 === 0)).toBe(true);
  });

  it('uses 5 percent steps for a three-genre mock', () => {
    const rows = previewGenreRows({
      genres: ['Drama', 'Romance', 'War'],
      mockEnabled: true,
    });
    expect(rows.map((row) => row.percent)).toEqual([50, 35, 15]);
    expect(rows.reduce((total, row) => total + (row.percent ?? 0), 0)).toBe(100);
  });

  it('omits the percent when only one genre or one mix weight exists', () => {
    expect(
      previewGenreRows({ genres: ['Drama'], mockEnabled: true }).map(previewGenreRowLabel),
    ).toEqual(['Drama']);
    expect(
      previewGenreRows({
        genres: ['Drama'],
        genreMix: [{ genre: 'Drama', weight: 100 }],
        mockEnabled: false,
      }).map(previewGenreRowLabel),
    ).toEqual(['Drama']);
  });

  it('does not replace a real mix when mock is on', () => {
    const rows = previewGenreRows({
      genres: ['Drama', 'Crime'],
      genreMix: [
        { genre: 'Thriller', weight: 55 },
        { genre: 'Drama', weight: 45 },
      ],
      mockEnabled: true,
    });
    expect(rows.map(previewGenreRowLabel)).toEqual(['Thriller 55%', 'Drama 45%']);
  });
});

describe('isGenreMixMockEnabled', () => {
  it('stays off without the query or storage flag', () => {
    expect(isGenreMixMockEnabled({ search: '' }, { getItem: () => null })).toBe(false);
  });

  it('turns on from the query param without storage', () => {
    expect(
      isGenreMixMockEnabled({ search: `?${GENRE_MIX_MOCK_QUERY}=1` }, { getItem: () => null }),
    ).toBe(true);
  });

  it('turns on from localStorage', () => {
    expect(
      isGenreMixMockEnabled(
        { search: '' },
        {
          getItem: (key) => (key === GENRE_MIX_MOCK_STORAGE_KEY ? '1' : null),
        },
      ),
    ).toBe(true);
  });
});

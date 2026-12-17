import { describe, expect, it } from 'vitest';
import { genreDisplayRows, parseGenreMix } from './genreMixView';

const casablanca = {
  weights: [
    { genre: 'Romance', weight: 40 },
    { genre: 'Drama', weight: 35 },
    { genre: 'War', weight: 25 },
  ],
  confidence: 'high',
};

describe('parseGenreMix', () => {
  it('keeps weights and confidence from an object', () => {
    expect(parseGenreMix(casablanca)).toEqual(casablanca);
  });

  it('rejects an array, an empty payload, and a broken weight', () => {
    expect(parseGenreMix(casablanca.weights)).toBeNull();
    expect(parseGenreMix(null)).toBeNull();
    expect(parseGenreMix({})).toBeNull();
    expect(parseGenreMix({ weights: [], confidence: 'high' })).toBeNull();
    expect(parseGenreMix({ weights: [{ genre: 'Drama', weight: '40' }], confidence: 'high' })).toBeNull();
    expect(parseGenreMix({ weights: [{ genre: 'Drama', weight: 40 }], confidence: 'medium' })).toBeNull();
  });
});

describe('genreDisplayRows', () => {
  it('shows Casablanca weights when confidence is high', () => {
    const rows = genreDisplayRows(['Drama', 'Romance', 'War'], parseGenreMix(casablanca));
    expect(rows.map((row) => `${row.name} ${row.percent}`)).toEqual([
      'Romance 40',
      'Drama 35',
      'War 25',
    ]);
    expect(rows.every((row) => row.estimated)).toBe(true);
  });

  it('shows Gladiator names only when confidence is low', () => {
    const rows = genreDisplayRows(['Drama', 'Action', 'Adventure'], parseGenreMix({
      weights: [
        { genre: 'Drama', weight: 40 },
        { genre: 'Action', weight: 40 },
        { genre: 'Adventure', weight: 20 },
      ],
      confidence: 'low',
    }));
    expect(rows).toEqual([
      { name: 'Drama', percent: null, estimated: false },
      { name: 'Action', percent: null, estimated: false },
      { name: 'Adventure', percent: null, estimated: false },
    ]);
  });

  it('shows a single genre as a name even when its weight is 100', () => {
    const rows = genreDisplayRows(['Horror'], parseGenreMix({
      weights: [{ genre: 'Horror', weight: 100 }],
      confidence: 'high',
    }));
    expect(rows).toEqual([{ name: 'Horror', percent: null, estimated: false }]);
  });

  it('falls back to genre names when the payload shape is wrong', () => {
    expect(parseGenreMix([{ genre: 'Drama', weight: 60 }])).toBeNull();
    expect(genreDisplayRows(['Drama', 'War'], null)).toEqual([
      { name: 'Drama', percent: null, estimated: false },
      { name: 'War', percent: null, estimated: false },
    ]);
  });
});

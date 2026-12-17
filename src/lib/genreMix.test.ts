import { describe, expect, it } from 'vitest';
import {
  buildDualMix,
  buildPrompt,
  confidenceFor,
  inputHash,
  normalizeGenres,
  redactSecrets,
  shuffleGenres,
  singleGenreMix,
  validateScorePayload,
  weightsFromMeans,
  type FilmInput,
} from './genreMix';

const hybrid: FilmInput = {
  movieId: 'tt0017136',
  title: 'Metropolis',
  year: 1927,
  genres: ['Drama', 'Sci-Fi'],
  plot: 'A city split between towers and machines.',
  tagline: 'There can be no understanding between the hands and the brain.',
};

describe('genreMix', () => {
  it('keeps the first spelling of a duplicated genre and rejects blanks', () => {
    expect(normalizeGenres([' Drama ', 'Drama', 'Sci-Fi'])).toEqual({
      ok: true,
      genres: ['Drama', 'Sci-Fi'],
    });
    expect(normalizeGenres(['Drama', ' '])).toEqual({ ok: false, reason: 'blank_genre' });
    expect(normalizeGenres([])).toEqual({ ok: false, reason: 'no_genres' });
  });

  it('shuffles from the film id and reverses when asked', () => {
    const genres = ['Drama', 'Sci-Fi', 'War', 'Crime'];
    const once = shuffleGenres(genres, 'tt0017136', false);
    const twice = shuffleGenres(genres, 'tt0017136', false);
    expect(twice).toEqual(once);
    expect(once.slice().sort()).toEqual(genres.slice().sort());
    expect(shuffleGenres(genres, 'tt0017136', true)).toEqual(once.slice().reverse());

    let moved = false;
    for (let index = 0; index < 30; index += 1) {
      const shuffled = shuffleGenres(genres, `tt${String(index).padStart(7, '0')}`, false);
      if (shuffled.join('|') !== genres.join('|')) moved = true;
    }
    expect(moved).toBe(true);
  });

  it('asks for dominance scores and does not add ratings', () => {
    const prompt = buildPrompt(hybrid, ['Sci-Fi', 'Drama']);
    expect(prompt).toContain('share of the viewing experience');
    expect(prompt).toContain('9-10');
    expect(prompt).toContain('7-8');
    expect(prompt).toContain('5-7');
    expect(prompt).toContain('1. Sci-Fi');
    expect(prompt).toContain('2. Drama');
    expect(prompt.toLowerCase()).not.toContain('imdb');
    expect(prompt.toLowerCase()).not.toContain('rotten');
    expect(prompt.toLowerCase()).not.toContain('rating');
  });

  it('hashes the canonical input and changes when the plot changes', () => {
    expect(inputHash(hybrid)).toBe(inputHash({ ...hybrid }));
    expect(inputHash({ ...hybrid, plot: 'Different plot.' })).not.toBe(inputHash(hybrid));
  });

  it('rejects a renamed genre, an out-of-range score, and a missing sentence', () => {
    expect(
      validateScorePayload(['Drama', 'Sci-Fi'], {
        scores: [
          { genre: 'Drama', strength: 8, evidence: 'The film is a social tragedy.' },
          { genre: 'Sci-Fi', strength: 7, evidence: 'The machine city is the other lead.' },
        ],
      }).ok,
    ).toBe(true);
    expect(
      validateScorePayload(['Drama'], {
        scores: [{ genre: 'Science Fiction', strength: 8, evidence: 'Renamed.' }],
      }),
    ).toEqual({ ok: false, reason: 'genre_mismatch' });
    expect(
      validateScorePayload(['Drama'], {
        scores: [{ genre: 'Drama', strength: 11, evidence: 'Too high.' }],
      }),
    ).toEqual({ ok: false, reason: 'strength_range' });
    expect(
      validateScorePayload(['Drama'], {
        scores: [{ genre: 'Drama', strength: 8, evidence: '   ' }],
      }),
    ).toEqual({ ok: false, reason: 'evidence' });
  });

  it('rounds mean strengths to 5% steps that sum to 100', () => {
    const weights = weightsFromMeans(['A', 'B'], { A: 8, B: 4 });
    expect(weights).toEqual([
      { genre: 'A', weight: 65 },
      { genre: 'B', weight: 35 },
    ]);
    const thirds = weightsFromMeans(['C', 'A', 'B'], { A: 1, B: 1, C: 1 });
    expect(thirds).toEqual([
      { genre: 'A', weight: 35 },
      { genre: 'B', weight: 35 },
      { genre: 'C', weight: 30 },
    ]);
    expect(weightsFromMeans(['A', 'B'], { A: 0, B: 0 })).toBeNull();
  });

  it('marks low confidence only for a gap above 2.5 or two clear different winners', () => {
    expect(confidenceFor(['Thriller', 'Drama'], { Thriller: 8, Drama: 6 }, { Thriller: 5.5, Drama: 4 })).toBe(
      'high',
    );
    expect(confidenceFor(['Thriller', 'Drama'], { Thriller: 8, Drama: 6 }, { Thriller: 5.4, Drama: 4 })).toBe(
      'low',
    );
    expect(confidenceFor(['Thriller', 'Drama'], { Thriller: 8, Drama: 7 }, { Thriller: 6, Drama: 7.5 })).toBe(
      'low',
    );
    expect(confidenceFor(['Drama', 'Thriller'], { Drama: 8, Thriller: 8 }, { Drama: 7, Thriller: 7 })).toBe(
      'high',
    );
    expect(
      confidenceFor(
        ['Romance', 'Drama', 'War'],
        { Romance: 8, Drama: 8, War: 5 },
        { Romance: 8.5, Drama: 8, War: 7 },
      ),
    ).toBe('high');
    expect(
      confidenceFor(
        ['Mystery', 'Romance', 'Thriller'],
        { Mystery: 6, Romance: 7, Thriller: 8 },
        { Mystery: 8.5, Romance: 7.5, Thriller: 8 },
      ),
    ).toBe('high');
    expect(
      confidenceFor(
        ['Thriller', 'Drama', 'Mystery'],
        { Thriller: 9, Drama: 6, Mystery: 4 },
        { Thriller: 8, Drama: 4, Mystery: 5 },
      ),
    ).toBe('high');
    expect(confidenceFor(['Thriller', 'Drama'], { Thriller: 8, Drama: 7.2 }, { Thriller: 7, Drama: 8 })).toBe(
      'high',
    );
  });

  it('stores a single-genre film as 100 without inventing model scores', () => {
    const mix = singleGenreMix(
      { ...hybrid, genres: ['Drama'] },
      '2026-12-16T00:00:00.000Z',
    );
    expect(mix.weights).toEqual([{ genre: 'Drama', weight: 100 }]);
    expect(mix.confidence).toBe('high');
    expect(mix.generation).toBe('single_genre');
    expect(mix.strengths['grok-4.7']).toEqual({});
    expect(mix.manual_override).toBe(false);
    expect(Array.isArray(mix)).toBe(false);
  });

  it('builds a dual mix from the two fixed model names', () => {
    const mix = buildDualMix(
      hybrid,
      {
        'grok-4.7': { Drama: 8, 'Sci-Fi': 6 },
        'gemini-3.8-flash': { Drama: 7, 'Sci-Fi': 5 },
      },
      '2026-12-16T00:00:00.000Z',
    );
    expect(mix?.weights.reduce((sum, item) => sum + item.weight, 0)).toBe(100);
    expect(mix?.weights.every((item) => item.weight % 5 === 0)).toBe(true);
    expect(mix?.confidence).toBe('high');
    expect(mix?.generation).toBe('dual_model');
    expect(mix && Array.isArray(mix)).toBe(false);
  });

  it('redacts key-shaped fragments', () => {
    expect(redactSecrets('denied xai-abcDEF_123 and AIzaSyPlaintextExample')).toBe(
      'denied xai-[redacted] and AIza[redacted]',
    );
  });
});

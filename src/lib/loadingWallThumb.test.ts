import { describe, expect, it } from 'vitest';
import {
  countLoadingWallThumbSlots,
  parseLoadingWallManifest,
  selectLoadingWallRoundItems,
  thumbPathForCanonical,
} from './loadingWallThumb';

describe('thumbPathForCanonical', () => {
  it('puts sourceVersion in the shared thumb filename', () => {
    expect(thumbPathForCanonical('tt6723592', '03017c9b924618b1')).toBe(
      'shared/tt6723592/poster-thumb-384x576-03017c9b924618b1.webp',
    );
  });

  it('keeps uid-owned canonicals on the shared thumb path', () => {
    expect(thumbPathForCanonical('tt0137523', 'aaaaaaaaaaaaaaaa')).toBe(
      'shared/tt0137523/poster-thumb-384x576-aaaaaaaaaaaaaaaa.webp',
    );
  });
});

describe('parseLoadingWallManifest', () => {
  it('keeps items whose thumb path carries the same sourceVersion', () => {
    const parsed = parseLoadingWallManifest({
      version: 1,
      items: [
        {
          id: 'tt6723592',
          canonicalPath: 'shared/tt6723592/poster.jpg',
          thumbPath: 'shared/tt6723592/poster-thumb-384x576-03017c9b924618b1.webp',
          sourceHash: '03017c9b924618b1aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
          sourceVersion: '03017c9b924618b1',
          thumbWidth: 384,
          thumbHeight: 576,
          thumbBytes: 13668,
        },
        {
          id: 'bad',
          canonicalPath: 'shared/bad/poster.jpg',
          thumbPath: 'shared/bad/poster-thumb-384x576.webp',
          sourceHash: 'abc',
          sourceVersion: 'abc',
        },
      ],
    });
    expect(parsed?.items.map((item) => item.id)).toEqual(['tt6723592']);
    expect(parsed?.items[0]?.thumbBytes).toBe(13668);
  });
});

describe('loading wall round selection', () => {
  it('counts visible rows plus one prefetch row, not the whole library', () => {
    const slots = countLoadingWallThumbSlots(4, 255, 40, [0, 58, 22, 74], 640);
    expect(slots).toBeGreaterThan(4);
    expect(slots).toBeLessThan(99);
    expect(slots % 4).toBe(0);
  });

  it('draws the round from the shuffled pool without taking every film', () => {
    const pool = Array.from({ length: 99 }, (_, index) => `tt${index}`);
    expect(selectLoadingWallRoundItems(pool, 20)).toEqual(pool.slice(0, 20));
    expect(selectLoadingWallRoundItems(pool, 20)).toHaveLength(20);
  });
});

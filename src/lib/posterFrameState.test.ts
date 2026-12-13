import { describe, expect, it } from 'vitest';
import { canSignPoster, nextSignAttempt, posterFrameMode } from './posterFrameState';

describe('poster frame', () => {
  it('shows a loading slot instead of an empty poster when a storage path exists', () => {
    expect(
      posterFrameMode({
        posterUrl: '',
        hasStoragePath: true,
        imageFailed: false,
      }),
    ).toBe('loading');
  });

  it('shows a fallback after signing fails and allows another try until the limit', () => {
    expect(
      posterFrameMode({
        posterUrl: '',
        hasStoragePath: true,
        imageFailed: true,
      }),
    ).toBe('fallback');
    expect(nextSignAttempt(0, false, true)).toBe(0);
    expect(canSignPoster(0, false)).toBe(false);
    expect(nextSignAttempt(0, true, true)).toBe(1);
    expect(canSignPoster(1, true)).toBe(true);
    expect(canSignPoster(3, true)).toBe(false);
  });
});

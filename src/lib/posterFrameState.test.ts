import { describe, expect, it } from 'vitest';
import { canSignPoster, nextSignAttempt, posterFrameMode, resolvePosterDisplayUrl } from './posterFrameState';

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

describe('poster display priority', () => {
  const signed = 'https://example.supabase.co/storage/v1/object/sign/filmbase-posters/shared/tt0133093/poster.jpg?token=1';
  const external = 'https://image.tmdb.org/t/p/w500/matrix.jpg';

  it('prefers the signed url while a storage path exists', () => {
    expect(resolvePosterDisplayUrl({
      posterUrl: signed,
      posterExternalUrl: external,
      hasStoragePath: true,
      signFailed: false,
      signedImageFailed: false,
    })).toBe(signed);
  });

  it('hides the external url until signing finishes', () => {
    expect(resolvePosterDisplayUrl({
      posterUrl: external,
      posterExternalUrl: external,
      hasStoragePath: true,
      signFailed: false,
      signedImageFailed: false,
    })).toBe('');
  });

  it('falls back to the external url when signing or the signed image fails', () => {
    expect(resolvePosterDisplayUrl({
      posterUrl: external,
      posterExternalUrl: external,
      hasStoragePath: true,
      signFailed: true,
      signedImageFailed: false,
    })).toBe(external);
    expect(resolvePosterDisplayUrl({
      posterUrl: signed,
      posterExternalUrl: external,
      hasStoragePath: true,
      signFailed: false,
      signedImageFailed: true,
    })).toBe(external);
  });

  it('uses the external url when there is no storage path', () => {
    expect(resolvePosterDisplayUrl({
      posterUrl: external,
      hasStoragePath: false,
      signFailed: false,
      signedImageFailed: false,
    })).toBe(external);
  });
});

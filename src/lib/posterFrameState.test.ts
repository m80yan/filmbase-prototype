import { describe, expect, it } from 'vitest';
import { posterFrameMode, resolvePosterDisplayUrl } from './posterFrameState';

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

  it('shows a fallback after the public poster fails and no url remains', () => {
    expect(
      posterFrameMode({
        posterUrl: '',
        hasStoragePath: true,
        imageFailed: true,
      }),
    ).toBe('fallback');
  });
});

describe('poster display priority', () => {
  const publicUrl =
    'https://example.supabase.co/storage/v1/object/public/filmbase-posters/shared/tt0133093/poster.jpg';
  const external = 'https://image.tmdb.org/t/p/w500/matrix.jpg';

  it('prefers the public url while a storage path exists', () => {
    expect(resolvePosterDisplayUrl({
      posterUrl: publicUrl,
      posterExternalUrl: external,
      hasStoragePath: true,
      signFailed: false,
      signedImageFailed: false,
    })).toBe(publicUrl);
  });

  it('falls back to the external url when the public image fails', () => {
    expect(resolvePosterDisplayUrl({
      posterUrl: publicUrl,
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

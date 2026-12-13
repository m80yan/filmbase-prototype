/** @vitest-environment jsdom */
import React from 'react';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { PosterFrame } from './PosterFrame';

afterEach(() => {
  cleanup();
});

describe('PosterFrame', () => {
  it('renders the loading glyph for an empty storage poster', () => {
    render(
      <PosterFrame
        title="Heat"
        posterUrl=""
        hasStoragePath
        imageFailed={false}
        naturalLoaded={false}
        imageClassName=""
        onLoad={() => {}}
        onError={() => {}}
      />,
    );
    expect(screen.getByTestId('poster-loading')).toBeTruthy();
    expect(screen.queryByTestId('poster-fallback')).toBeNull();
  });

  it('fades poster in when naturalLoaded becomes true', () => {
    const { rerender } = render(
      <PosterFrame
        title="Heat"
        posterUrl="https://example.com/poster.jpg"
        hasStoragePath={false}
        imageFailed={false}
        naturalLoaded={false}
        imageClassName="h-full w-full object-cover"
        onLoad={() => {}}
        onError={() => {}}
      />,
    );
    const image = screen.getByTestId('poster-image');
    expect(image.className).toContain('opacity-0');
    rerender(
      <PosterFrame
        title="Heat"
        posterUrl="https://example.com/poster.jpg"
        hasStoragePath={false}
        imageFailed={false}
        naturalLoaded
        imageClassName="h-full w-full object-cover"
        onLoad={() => {}}
        onError={() => {}}
      />,
    );
    expect(screen.getByTestId('poster-image').className).toContain('opacity-100');
  });

  it('renders the title fallback when signing has failed', () => {
    render(
      <PosterFrame
        title="Heat"
        posterUrl=""
        hasStoragePath
        imageFailed
        naturalLoaded={false}
        imageClassName=""
        onLoad={() => {}}
        onError={() => {}}
      />,
    );
    expect(screen.getByTestId('poster-fallback').textContent).toContain('Heat');
    expect(screen.queryByTestId('poster-image')).toBeNull();
  });
});

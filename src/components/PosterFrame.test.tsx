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

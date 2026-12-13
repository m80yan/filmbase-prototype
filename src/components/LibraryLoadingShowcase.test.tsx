/** @vitest-environment jsdom */
import React from 'react';
import { cleanup, render } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { LibraryLoadingShowcase } from './LibraryLoadingShowcase';

afterEach(() => {
  cleanup();
});

describe('LibraryLoadingShowcase', () => {
  it('renders only the current poster and prefetches the next one', () => {
    const requested: string[] = [];
    class FakeImage {
      decoding = '';
      set src(value: string) {
        requested.push(value);
      }
    }
    vi.stubGlobal('Image', FakeImage);
    const { container } = render(
      <LibraryLoadingShowcase
        items={[
          { id: 'a', image: '/a.jpg', title: 'Alpha', year: 2001 },
          { id: 'b', image: '/b.jpg', title: 'Beta', year: 2002 },
          { id: 'c', image: '/c.jpg', title: 'Gamma', year: 2003 },
        ]}
      />,
    );
    const images = container.querySelectorAll('img');
    expect(images).toHaveLength(1);
    expect(requested).toHaveLength(1);
    expect(requested[0]).not.toBe(images[0].getAttribute('src'));
    vi.unstubAllGlobals();
  });
});

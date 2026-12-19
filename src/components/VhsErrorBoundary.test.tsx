/** @vitest-environment jsdom */
import React from 'react';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { VhsErrorBoundary } from './VhsErrorBoundary';

afterEach(() => {
  cleanup();
});

function CrashChild({ shouldThrow }: { shouldThrow: boolean }) {
  if (shouldThrow) {
    throw new Error('Error creating WebGL context.');
  }
  return <div data-testid="vhs-ok">ok</div>;
}

describe('VhsErrorBoundary', () => {
  it('catches 3D errors and falls back without crashing the host tree', () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const onError = vi.fn();

    render(
      <div>
        <span data-testid="plain-preview">Plain Preview Poster</span>
        <VhsErrorBoundary resetKey="film-1" onError={onError}>
          <CrashChild shouldThrow />
        </VhsErrorBoundary>
      </div>,
    );

    expect(screen.getByTestId('plain-preview').textContent).toBe('Plain Preview Poster');
    expect(screen.queryByTestId('vhs-ok')).toBeNull();
    expect(onError).toHaveBeenCalledTimes(1);
    spy.mockRestore();
  });

  it('resets when resetKey changes', () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const { rerender } = render(
      <VhsErrorBoundary resetKey="film-1">
        <CrashChild shouldThrow />
      </VhsErrorBoundary>,
    );
    expect(screen.queryByTestId('vhs-ok')).toBeNull();

    rerender(
      <VhsErrorBoundary resetKey="film-2">
        <CrashChild shouldThrow={false} />
      </VhsErrorBoundary>,
    );
    expect(screen.getByTestId('vhs-ok')).toBeTruthy();
    spy.mockRestore();
  });
});

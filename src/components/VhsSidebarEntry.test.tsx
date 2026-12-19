/** @vitest-environment jsdom */
import React from 'react';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { findVhsSleeve } from '../lib/vhsSleeveCatalog';
import {
  VHS_FLOATING_BOX_HEIGHT_PX,
  VHS_SIDEBAR_BOX_HEIGHT_PX,
} from '../lib/vhsViewerControls';
import { VhsSidebarEntry, VhsSidebarPosterReturn } from './VhsSidebarEntry';

vi.mock('./VhsBoxViewer', () => ({
  default: () => <div data-testid="mock-vhs-box-viewer" />,
}));

afterEach(() => {
  cleanup();
});

describe('VhsSidebarEntry', () => {
  const sampleSleeve = findVhsSleeve('A Clockwork Orange', 1971)!;

  it('renders nothing when hidden', () => {
    const { container } = render(
      <VhsSidebarEntry sleeve={sampleSleeve} hidden onOpen={() => {}} />,
    );
    expect(container.firstChild).toBeNull();
  });

  it('renders 144px sidebar box with cursor-following hint to the right of pointer', () => {
    render(<VhsSidebarEntry sleeve={sampleSleeve} hidden={false} onOpen={() => {}} />);
    const button = screen.getByRole('button', { name: 'View VHS box' });
    expect(button.getAttribute('data-vhs-entry-placement')).toBe('sidebar');
    expect(button.style.height).toBe(`${VHS_SIDEBAR_BOX_HEIGHT_PX}px`);
    expect(button.style.width).toBe(`${VHS_SIDEBAR_BOX_HEIGHT_PX}px`);
    expect(screen.queryByTestId('vhs-cursor-hint')).toBeNull();

    fireEvent.pointerMove(button, { clientX: 120, clientY: 500 });
    const hint = screen.getByTestId('vhs-cursor-hint');
    expect(hint.textContent).toBe('View VHS box');
    expect(parseFloat(hint.style.left)).toBeGreaterThan(120);
    expect(hint.style.top).toBe('500px');

    fireEvent.pointerLeave(button);
    expect(screen.queryByTestId('vhs-cursor-hint')).toBeNull();
  });

  it('keeps floating fallback at 72px and stops click propagation', () => {
    const onOpen = vi.fn();
    const onParentClick = vi.fn();

    render(
      <div onClick={onParentClick}>
        <VhsSidebarEntry sleeve={sampleSleeve} hidden={false} variant="floating" onOpen={onOpen} />
      </div>,
    );

    const button = screen.getByRole('button', { name: 'View VHS box' });
    expect(button.getAttribute('data-vhs-entry-placement')).toBe('floating');
    expect(button.style.height).toBe(`${VHS_FLOATING_BOX_HEIGHT_PX}px`);

    fireEvent.click(button);
    expect(onOpen).toHaveBeenCalledTimes(1);
    expect(onParentClick).not.toHaveBeenCalled();
  });
});

describe('VhsSidebarPosterReturn', () => {
  it('renders poster thumbnail and triggers onReturn on click', () => {
    const onReturn = vi.fn();
    render(
      <VhsSidebarPosterReturn
        title="American History X"
        posterUrl="https://example.com/poster.jpg"
        onReturn={onReturn}
      />,
    );
    const button = screen.getByTestId('vhs-sidebar-poster-return');
    const img = screen.getByAltText('American History X');
    expect(img.getAttribute('src')).toBe('https://example.com/poster.jpg');

    fireEvent.click(button);
    expect(onReturn).toHaveBeenCalledTimes(1);
  });
});

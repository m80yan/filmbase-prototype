/** @vitest-environment jsdom */
import React from 'react';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { VHS_SLEEVE_CATALOG } from '../lib/vhsSleeveCatalog';
import { VhsSidebarEntry } from './VhsSidebarEntry';

vi.mock('./VhsBoxViewer', () => ({
  default: () => <div data-testid="mock-vhs-box-viewer" />,
}));

afterEach(() => {
  cleanup();
});

describe('VhsSidebarEntry', () => {
  const sampleSleeve = VHS_SLEEVE_CATALOG[0];

  it('renders nothing when hidden', () => {
    const { container } = render(
      <VhsSidebarEntry sleeve={sampleSleeve} hidden onOpen={() => {}} />,
    );
    expect(container.firstChild).toBeNull();
  });

  it('supports sidebar and floating placements and stops click propagation', () => {
    const onOpen = vi.fn();
    const onParentClick = vi.fn();

    render(
      <div onClick={onParentClick}>
        <VhsSidebarEntry sleeve={sampleSleeve} hidden={false} variant="floating" onOpen={onOpen} />
      </div>,
    );

    const button = screen.getByRole('button', { name: 'View VHS box' });
    expect(button.getAttribute('data-vhs-entry-placement')).toBe('floating');

    fireEvent.click(button);
    expect(onOpen).toHaveBeenCalledTimes(1);
    expect(onParentClick).not.toHaveBeenCalled();
  });
});

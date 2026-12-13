import { describe, expect, it } from 'vitest';
import {
  SIDEBAR_FILTER_LIST_REVEAL_LAG_MS,
  SIDEBAR_FILTER_SECTION_STAGGER_MS,
  sidebarFilterSectionStaggerDelayMs,
  sidebarFilterSectionStaggerDelaySec,
} from './sidebarFilterStaggerReveal';

describe('sidebarFilterStaggerReveal', () => {
  it('staggers section delays when motion is allowed', () => {
    expect(sidebarFilterSectionStaggerDelayMs(0, { prefersReducedMotion: false })).toBe(0);
    expect(sidebarFilterSectionStaggerDelayMs(1, { prefersReducedMotion: false })).toBe(
      SIDEBAR_FILTER_SECTION_STAGGER_MS,
    );
    expect(sidebarFilterSectionStaggerDelayMs(2, { prefersReducedMotion: false })).toBe(
      SIDEBAR_FILTER_SECTION_STAGGER_MS * 2,
    );
    expect(sidebarFilterSectionStaggerDelaySec(2, { prefersReducedMotion: false })).toBe(0.52);
    expect(
      (sidebarFilterSectionStaggerDelayMs(2, { prefersReducedMotion: false }) +
        SIDEBAR_FILTER_LIST_REVEAL_LAG_MS) /
        1000,
    ).toBe(0.7);
  });

  it('uses zero delay when reduced motion is preferred', () => {
    expect(sidebarFilterSectionStaggerDelayMs(2, { prefersReducedMotion: true })).toBe(0);
  });
});
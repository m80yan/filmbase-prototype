import { describe, expect, it } from 'vitest';
import { clampSidebarFilmsCount, resolveSidebarAllFilmsCount } from './librarySidebarFilmsCount';

describe('librarySidebarFilmsCount', () => {
  it('uses movies length as authoritative total in default view', () => {
    const result = resolveSidebarAllFilmsCount({
      isAllFilmsDefaultView: true,
      movies: Array.from({ length: 99 }, (_, i) => ({
        id: String(i),
        title: `Film ${i}`,
      })) as never[],
      filteredCount: 99,
    });
    expect(result.display).toBe(99);
    expect(result.authoritativeMax).toBe(99);
  });

  it('never clamps below zero and never exceeds authoritative max', () => {
    expect(clampSidebarFilmsCount(500, 99)).toBe(99);
    expect(clampSidebarFilmsCount(-3, 99)).toBe(0);
  });

  it('uses filtered count when not in default view', () => {
    const result = resolveSidebarAllFilmsCount({
      isAllFilmsDefaultView: false,
      movies: Array.from({ length: 99 }, (_, i) => ({
        id: String(i),
        title: `Film ${i}`,
      })) as never[],
      filteredCount: 12,
    });
    expect(result.display).toBe(12);
    expect(result.authoritativeMax).toBe(12);
  });
});
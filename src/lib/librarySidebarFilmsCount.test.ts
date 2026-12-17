import { describe, expect, it } from 'vitest';
import {
  clampSidebarFilmsCount,
  resolveSidebarAllFilmsCount,
  selectLoadingSidebarAllFilmsCount,
} from './librarySidebarFilmsCount';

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

  it('freezes the first All Films count and ignores a later library total', () => {
    const seed = selectLoadingSidebarAllFilmsCount(false, {
      display: 4,
      authoritativeMax: 4,
    });
    expect(seed).toEqual({ display: 4, authoritativeMax: 4 });
    expect(
      selectLoadingSidebarAllFilmsCount(true, { display: 99, authoritativeMax: 99 }),
    ).toBeNull();
  });

  it('does not freeze an unknown All Films count', () => {
    expect(
      selectLoadingSidebarAllFilmsCount(false, { display: null, authoritativeMax: null }),
    ).toBeNull();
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
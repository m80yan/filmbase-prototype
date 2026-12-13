import type { Movie } from '../types';
import { readCachedPublicLibrary } from './libraryStartup';

export type SidebarAllFilmsCountState = {
  /** 侧栏展示值；`null` 表示未知（显示占位）。 */
  display: number | null;
  /** 权威上界：计数动画与展示均不得超过此值。 */
  authoritativeMax: number | null;
};

/**
 * 解析侧栏 All Films 计数：禁止用 loading poster pool / manifest 条数冒充总片库。
 *
 * @param input 片单、筛选结果与是否默认视图
 */
export function resolveSidebarAllFilmsCount(input: {
  isAllFilmsDefaultView: boolean;
  movies: readonly Movie[];
  filteredCount: number;
}): SidebarAllFilmsCountState {
  if (!input.isAllFilmsDefaultView) {
    const display = Math.max(0, input.filteredCount);
    return { display, authoritativeMax: display };
  }

  if (input.movies.length > 0) {
    const total = input.movies.length;
    return { display: total, authoritativeMax: total };
  }

  const cached = readCachedPublicLibrary();
  if (cached && cached.length > 0) {
    const total = cached.length;
    return { display: total, authoritativeMax: total };
  }

  return { display: null, authoritativeMax: null };
}

/**
 * 将展示值钳制在权威总数内（用于 count-up 动画）。
 *
 * @param value 当前展示
 * @param authoritativeMax 权威总数
 */
export function clampSidebarFilmsCount(value: number, authoritativeMax: number | null): number {
  if (authoritativeMax == null) return Math.max(0, value);
  return Math.min(authoritativeMax, Math.max(0, value));
}
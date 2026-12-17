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
 * 本次 loading 的 All Films 只取第一次有数字的计数。
 * 已经冻结后，片库到达带来的新总数返回 null，调用方保持原数字，直到 loading 结束。
 *
 * @param alreadyFrozen 这次 loading 是否已经记下计数
 * @param next 按当前片单解析出的计数
 */
export function selectLoadingSidebarAllFilmsCount(
  alreadyFrozen: boolean,
  next: SidebarAllFilmsCountState,
): SidebarAllFilmsCountState | null {
  if (alreadyFrozen) return null;
  if (next.display == null) return null;
  return { display: next.display, authoritativeMax: next.display };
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
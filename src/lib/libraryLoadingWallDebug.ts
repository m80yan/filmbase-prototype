/**
 * 海报墙运行时调参（调试面板拷贝后写入常量）。
 */
export type LibraryLoadingWallDebugTuning = {
  speedPxPerSec: number;
  direction: 1 | -1;
  columnGapMul: number;
  rowGapMul: number;
};

/** 编辑器中的墙滚动调参（含暂停）。 */
export type LibraryLoadingWallEditorDebug = LibraryLoadingWallDebugTuning & {
  paused: boolean;
};

/** 默认墙动画参数；`SHOW_LIBRARY_LOADING_WALL_DEBUG` 关闭后仍使用此处常量。 */
export const LIBRARY_LOADING_WALL_TUNING: LibraryLoadingWallDebugTuning = {
  speedPxPerSec: 28,
  direction: 1,
  columnGapMul: 2,
  rowGapMul: 2,
};

/** `localStorage` 键：为 `1` 时启动页永不自动进片库，直至调试面板点「进入片库」。 */
export const LIBRARY_LOADING_DEBUG_STORAGE_KEY = 'filmbase.libraryLoadingDebug';

/**
 * 是否处于产品级加载墙调试（刷新后仍生效，调完请在面板关闭）。
 */
export function isLibraryLoadingDebugEnabled(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    if (import.meta.env.DEV) {
      const query = new URLSearchParams(window.location.search);
      if (query.get('libraryLoadingDebug') === '1') return true;
    }
    return window.localStorage.getItem(LIBRARY_LOADING_DEBUG_STORAGE_KEY) === '1';
  } catch {
    return false;
  }
}

/**
 * 开启/关闭加载墙调试持有（写入 `localStorage`）。
 *
 * @param enabled 是否启用
 */
export function setLibraryLoadingDebugEnabled(enabled: boolean): void {
  if (typeof window === 'undefined') return;
  try {
    if (enabled) {
      window.localStorage.setItem(LIBRARY_LOADING_DEBUG_STORAGE_KEY, '1');
    } else {
      window.localStorage.removeItem(LIBRARY_LOADING_DEBUG_STORAGE_KEY);
    }
  } catch {
    /* 嵌入环境可能禁用 storage */
  }
}

/**
 * 生成可粘贴给 Agent 的 JSON，用于写入 `LIBRARY_LOADING_WALL_TUNING`。
 *
 * @param tuning 当前滑条参数
 */
export function formatLibraryLoadingWallDebugForCopy(
  tuning: LibraryLoadingWallDebugTuning,
): string {
  const payload = {
    libraryLoadingWallTuning: {
      speedPxPerSec: Number(tuning.speedPxPerSec.toFixed(2)),
      direction: tuning.direction,
      columnGapMul: Number(tuning.columnGapMul.toFixed(4)),
      rowGapMul: Number(tuning.rowGapMul.toFixed(4)),
    },
    instruction:
      '请将 libraryLoadingWallTuning 写入 src/lib/libraryLoadingWallDebug.ts 的 LIBRARY_LOADING_WALL_TUNING',
  };
  return JSON.stringify(payload, null, 2);
}
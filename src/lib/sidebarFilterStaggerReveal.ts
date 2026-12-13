import { useEffect, useState } from 'react';

/** loading 期侧栏筛选标题行透明度（shimmer 占位）。 */
export const SIDEBAR_FILTER_LOADING_OPACITY = 0.45;

/** hydrate 后每段标题/列表淡入时长（ms）。 */
export const SIDEBAR_FILTER_SECTION_REVEAL_MS = 560;

/** hydrate 后 Genre → Year → My Rating 开始淡入的间隔（ms）。 */
export const SIDEBAR_FILTER_SECTION_STAGGER_MS = 260;

/** 列表展开相对同节标题的额外 delay（ms），先标题后内容。 */
export const SIDEBAR_FILTER_LIST_REVEAL_LAG_MS = 180;

/** hydrate 错峰淡入起点 opacity（相对 loading 的 0.45 更明显）。 */
export const SIDEBAR_FILTER_REVEAL_OPACITY_FROM = 0.18;

export type SidebarFilterSectionId = 'genre' | 'year' | 'ratings';

/** 自上而下渐显顺序。 */
export const SIDEBAR_FILTER_SECTION_ORDER: readonly SidebarFilterSectionId[] = [
  'genre',
  'year',
  'ratings',
] as const;

/**
 * @param sectionIndex 0 = Genre，1 = Year，2 = My Rating
 */
export function sidebarFilterSectionStaggerDelayMs(
  sectionIndex: number,
  options: { prefersReducedMotion: boolean },
): number {
  if (options.prefersReducedMotion) return 0;
  return Math.max(0, sectionIndex) * SIDEBAR_FILTER_SECTION_STAGGER_MS;
}

/**
 * @param sectionIndex 0 = Genre，1 = Year，2 = My Rating
 */
export function sidebarFilterSectionStaggerDelaySec(
  sectionIndex: number,
  options: { prefersReducedMotion: boolean },
): number {
  return sidebarFilterSectionStaggerDelayMs(sectionIndex, options) / 1000;
}

function readPrefersReducedMotion(): boolean {
  return (
    typeof window !== 'undefined' &&
    window.matchMedia?.('(prefers-reduced-motion: reduce)').matches === true
  );
}

/**
 * 片库 hydrate 后侧栏筛选区块自上而下错峰淡入；同步控制 shimmer 与真实标题切换时机。
 *
 * @param isMoviesHydrated 片库是否已就绪
 */
export function useSidebarFilterStaggerReveal(isMoviesHydrated: boolean) {
  const [prefersReducedMotion, setPrefersReducedMotion] = useState(readPrefersReducedMotion);
  const [labelsReady, setLabelsReady] = useState<Record<SidebarFilterSectionId, boolean>>({
    genre: false,
    year: false,
    ratings: false,
  });

  useEffect(() => {
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    const sync = () => setPrefersReducedMotion(mq.matches);
    sync();
    mq.addEventListener('change', sync);
    return () => mq.removeEventListener('change', sync);
  }, []);

  useEffect(() => {
    if (!isMoviesHydrated) {
      setLabelsReady({ genre: false, year: false, ratings: false });
      return;
    }
    if (prefersReducedMotion) {
      setLabelsReady({ genre: true, year: true, ratings: true });
      return;
    }
    const timers = SIDEBAR_FILTER_SECTION_ORDER.map((id, index) =>
      window.setTimeout(() => {
        setLabelsReady((prev) => ({ ...prev, [id]: true }));
      }, sidebarFilterSectionStaggerDelayMs(index, { prefersReducedMotion: false })),
    );
    return () => timers.forEach((timerId) => window.clearTimeout(timerId));
  }, [isMoviesHydrated, prefersReducedMotion]);

  const getStaggerDelaySec = (sectionIndex: number) =>
    isMoviesHydrated
      ? sidebarFilterSectionStaggerDelaySec(sectionIndex, { prefersReducedMotion })
      : 0;

  const getListStaggerDelaySec = (sectionIndex: number) => {
    if (!isMoviesHydrated || prefersReducedMotion) return getStaggerDelaySec(sectionIndex);
    return (
      sidebarFilterSectionStaggerDelayMs(sectionIndex, { prefersReducedMotion: false }) +
      SIDEBAR_FILTER_LIST_REVEAL_LAG_MS
    ) / 1000;
  };

  const isSectionLabelReady = (id: SidebarFilterSectionId) =>
    isMoviesHydrated && (prefersReducedMotion || labelsReady[id]);

  return {
    getStaggerDelaySec,
    getListStaggerDelaySec,
    isSectionLabelReady,
    prefersReducedMotion,
  };
}
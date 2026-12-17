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

/**
 * 与 `App` 里 Framer 缓动 `[0.22, 1, 0.36, 1]` 相同，给侧栏 FLIP 的 CSS transition 用。
 */
export const SIDEBAR_FILTER_SECTION_REVEAL_EASE_CSS = 'cubic-bezier(0.22, 1, 0.36, 1)';

/**
 * 侧栏三块筛选区的 FLIP 过渡。只动画 `transform` 或 `opacity`，不动画 `height`。
 *
 * @param property 过渡属性
 */
export function sidebarFilterFlipTransition(property: 'transform' | 'opacity'): string {
  return `${property} ${SIDEBAR_FILTER_SECTION_REVEAL_MS}ms ${SIDEBAR_FILTER_SECTION_REVEAL_EASE_CSS}`;
}

/**
 * 布局已经落在新位置之后，把节点从上次记录的 `offsetTop` 用 `translateY` 滑回去。
 * 每个方向只在调用时读一次布局，随后的 560ms 只改 transform。
 *
 * @param nodes 参与位移的区块，键在两次切换之间保持稳定
 * @param previousTops 上次布局的 `offsetTop`，函数会改成这一次的值
 * @param options.reducedMotion 为真时只更新记录，不播放
 */
export function playSidebarSectionFlip(
  nodes: ReadonlyMap<string, HTMLElement>,
  previousTops: Map<string, number>,
  options: { reducedMotion: boolean },
): void {
  const elements = [...nodes.entries()];
  const lists = elements.flatMap(([, el]) => [
    ...el.querySelectorAll<HTMLElement>('[data-sidebar-flip-list]'),
  ]);
  for (const [, el] of elements) {
    el.getAnimations().forEach((animation) => animation.cancel());
    el.style.transition = 'none';
    el.style.transform = '';
  }
  for (const list of lists) {
    list.getAnimations().forEach((animation) => animation.cancel());
    list.style.transition = 'none';
    list.style.opacity = '';
  }

  const nextTops = new Map<string, number>();
  for (const [id, el] of elements) nextTops.set(id, el.offsetTop);
  const hadPrevious = previousTops.size > 0;
  const moving: HTMLElement[] = [];
  if (hadPrevious && !options.reducedMotion) {
    for (const [id, el] of elements) {
      const before = previousTops.get(id);
      const after = nextTops.get(id);
      if (before == null || after == null) continue;
      const dy = before - after;
      if (Math.abs(dy) < 0.5) continue;
      el.style.transform = `translateY(${dy}px)`;
      moving.push(el);
    }
  }
  previousTops.clear();
  for (const [id, top] of nextTops) previousTops.set(id, top);
  if (!hadPrevious || options.reducedMotion || moving.length === 0) return;

  for (const list of lists) list.style.opacity = String(SIDEBAR_FILTER_REVEAL_OPACITY_FROM);
  void moving[0].offsetHeight;
  const clearInline = (event: TransitionEvent) => {
    const target = event.currentTarget;
    if (!(target instanceof HTMLElement) || event.target !== target) return;
    if (event.propertyName === 'transform') {
      target.style.transition = '';
      target.style.transform = '';
    }
    if (event.propertyName === 'opacity') {
      target.style.transition = '';
      target.style.opacity = '';
    }
  };
  for (const el of moving) {
    el.style.transition = sidebarFilterFlipTransition('transform');
    el.style.transform = 'translateY(0px)';
    el.addEventListener('transitionend', clearInline, { once: true });
  }
  for (const list of lists) {
    list.style.transition = sidebarFilterFlipTransition('opacity');
    list.style.opacity = '1';
    list.addEventListener('transitionend', clearInline, { once: true });
  }
}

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
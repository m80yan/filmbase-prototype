import React, { useEffect, useState } from 'react';

/** 与 `public/loading-library/data/loading-posters.json` 条目结构一致。 */
export type LoadingLibraryPosterItem = {
  id: string;
  image: string;
  title: string;
  year: number;
};

const LOADING_POSTERS_JSON_URL = '/loading-library/data/loading-posters.json';

const SHOWCASE_ITEM_MS = 1500;

/**
 * 打乱加载海报顺序。每次进入加载态重新抽，不改清单本身。
 *
 * @param items 清单条目
 */
export function shuffleLoadingPosters<T>(items: readonly T[]): T[] {
  const next = items.slice();
  for (let index = next.length - 1; index > 0; index -= 1) {
    const swap = Math.floor(Math.random() * (index + 1));
    const current = next[index];
    next[index] = next[swap];
    next[swap] = current;
  }
  return next;
}

/**
 * 片库加载时：从本地 JSON 读取条目，按固定间隔轮换展示海报 +「标题 · 年份」单行文案。
 * 仅展示用，不请求 Supabase；卸载时停止定时器。
 */
export function LibraryLoadingShowcase({
  items: providedItems,
}: {
  /** 测试直接注入清单。页面上不传，改读本地 JSON。 */
  items?: LoadingLibraryPosterItem[];
} = {}) {
  const [items, setItems] = useState<LoadingLibraryPosterItem[] | null>(
    providedItems ? shuffleLoadingPosters(providedItems) : null,
  );
  const [index, setIndex] = useState(0);

  useEffect(() => {
    if (providedItems) return;
    let cancelled = false;
    (async () => {
      try {
        const res = await fetch(LOADING_POSTERS_JSON_URL);
        if (!res.ok || cancelled) return;
        const data: unknown = await res.json();
        if (!Array.isArray(data) || cancelled) return;
        const parsed: LoadingLibraryPosterItem[] = [];
        for (const row of data) {
          if (!row || typeof row !== 'object') continue;
          const r = row as Record<string, unknown>;
          const id = typeof r.id === 'string' ? r.id : '';
          let image = typeof r.image === 'string' ? r.image : '';
          const title = typeof r.title === 'string' ? r.title : '';
          const year = typeof r.year === 'number' && Number.isFinite(r.year) ? r.year : NaN;
          if (!id || !image || !title || Number.isNaN(year)) continue;
          /** 与磁盘 ASCII 文件名对齐；路径中含 ASCII `'` 或 Unicode `'`（U+2019）时易与真实文件名不一致导致 404。 */
          if (
            id === 'a-travelers-needs-2024' ||
            /a-traveler['\u2019]s-needs-2024\.jpg$/i.test(image)
          ) {
            image = '/loading-library/posters/a-travelers-needs-2024.jpg';
          }
          parsed.push({ id, image, title, year });
        }
        if (!cancelled) setItems(shuffleLoadingPosters(parsed));
      } catch {
        if (!cancelled) setItems([]);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [providedItems]);

  useEffect(() => {
    if (!items || items.length < 2) return;
    const next = items[(index + 1) % items.length];
    const prefetched = new Image();
    prefetched.decoding = 'async';
    prefetched.src = encodeURI(next.image);
  }, [items, index]);

  useEffect(() => {
    if (!items || items.length === 0) return;

    const id = window.setInterval(() => {
      setIndex((i) => (i + 1) % items.length);
    }, SHOWCASE_ITEM_MS);

    return () => window.clearInterval(id);
  }, [items]);

  if (!items || items.length === 0) return null;

  const item = items[index % items.length];

  return (
    <div className="flex w-full flex-col items-center" aria-hidden>
      <div className="h-[171px] w-[114px] shrink-0">
        <img
          draggable={false}
          src={encodeURI(item.image)}
          alt=""
          width={114}
          height={171}
          className="pointer-events-none h-[171px] w-[114px] object-cover object-top shadow-lg select-none"
          decoding="async"
        />
      </div>
      <div className="mt-[16px] w-[114px] overflow-visible text-left">
        <div className="inline-block min-w-full w-max max-w-[min(92vw,28rem)] align-top">
          <p className="break-words text-sm font-medium leading-5 tracking-wide text-white/45">
            {item.title}
          </p>
          <p className="text-sm font-medium leading-5 tracking-wide text-white/45">{item.year}</p>
        </div>
      </div>
    </div>
  );
}

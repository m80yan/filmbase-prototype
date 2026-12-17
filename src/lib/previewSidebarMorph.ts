/**
 * Preview 侧栏 Genre 收拢的显示层。
 * 真实 `genre_mix` 是 `{ weights, confidence }`；mock 不写回影片、默认关闭。
 */

import { genreDisplayRows, type GenreMixView } from './genreMixView';

export type PreviewGenreRow = {
  name: string;
  /** `null` 表示这一行不显示百分号。 */
  percent: number | null;
  /** 来自高置信 `genre_mix` 或本地 mock 时，hover 才显示 “AI estimated”。 */
  estimated: boolean;
};

/** 本地 mock 开关：`localStorage['filmbase:genre-mix-mock'] === '1'`。 */
export const GENRE_MIX_MOCK_STORAGE_KEY = 'filmbase:genre-mix-mock';

/** 本地 mock 开关：URL `?genreMixMock=1`。不写入片库。 */
export const GENRE_MIX_MOCK_QUERY = 'genreMixMock';

type MockLocation = { search: string } | null | undefined;
type MockStorage = { getItem: (key: string) => string | null } | null | undefined;

/**
 * mock 是否打开。查询参数优先，其次 localStorage。两者都没有则为关。
 *
 * @param location 通常是 `window.location`；无 window 时传 null
 * @param storage 通常是 `window.localStorage`；读失败视为关
 */
export function isGenreMixMockEnabled(location: MockLocation, storage: MockStorage): boolean {
  const search = location?.search ?? '';
  const params = new URLSearchParams(search.startsWith('?') ? search.slice(1) : search);
  if (params.get(GENRE_MIX_MOCK_QUERY) === '1') return true;
  try {
    return storage?.getItem(GENRE_MIX_MOCK_STORAGE_KEY) === '1';
  } catch {
    return false;
  }
}

/**
 * Preview 要画的 Genre 行。
 * 有真实 mix 时交给 `genreDisplayRows`：高置信且至少两个类型才显示百分比，低置信和单类型只留名称。
 * mock 只在没有 mix、开关打开、且至少两个类型时补一组 5% 步进的百分比。
 *
 * @param input 已规范化的类型名，以及可选的已解析 mix
 */
export function previewGenreRows(input: {
  genres: string[];
  genreMix?: GenreMixView | null;
  mockEnabled: boolean;
}): PreviewGenreRow[] {
  if (input.genreMix && input.genreMix.weights.length > 0) {
    return genreDisplayRows(input.genres, input.genreMix);
  }

  const names = uniqueNames(input.genres);
  if (!input.mockEnabled || names.length < 2) {
    return names.map((name) => ({ name, percent: null, estimated: false }));
  }

  const percents = mockPercents(names.length);
  return names.map((name, index) => ({
    name,
    percent: percents[index] ?? 0,
    estimated: true,
  }));
}

/**
 * 侧栏 Genre 行文案。没有百分比时只返回名称。
 *
 * @param row `previewGenreRows` 的一条
 */
export function previewGenreRowLabel(row: PreviewGenreRow): string {
  if (row.percent == null) return row.name;
  return `${row.name} ${row.percent}%`;
}

/**
 * 去空白、去重，保留原顺序。
 *
 * @param genres 影片 genre 列表
 */
function uniqueNames(genres: string[]): string[] {
  const seen = new Set<string>();
  const names: string[] = [];
  for (const raw of genres) {
    const name = raw.trim();
    if (!name || seen.has(name)) continue;
    seen.add(name);
    names.push(name);
  }
  return names;
}

/**
 * mock 百分比：靠前的类型权重大，全部是 5 的倍数，合计 100。
 * 单个类型不在这里出百分比。
 *
 * @param count 类型个数，至少为 2
 */
function mockPercents(count: number): number[] {
  if (count < 2) return [];
  const raw = Array.from({ length: count }, (_, index) => count - index);
  const sum = raw.reduce((total, value) => total + value, 0);
  const percents = raw.map((value) => Math.round((value / sum) * 100 / 5) * 5);
  let drift = 100 - percents.reduce((total, value) => total + value, 0);
  let guard = 0;
  while (drift !== 0 && guard < count * 4) {
    const index = guard % count;
    const step = drift > 0 ? 5 : -5;
    const next = (percents[index] ?? 0) + step;
    if (next >= 5 && next <= 95) {
      percents[index] = next;
      drift -= step;
    }
    guard += 1;
  }
  return percents;
}

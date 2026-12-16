/**
 * Preview 侧栏 Genre 收拢的显示层。
 * `genre_mix` 只读；mock 不写回影片、默认关闭。
 */

export type GenreMixEntry = {
  genre: string;
  /**
   * 权重。一组里全部落在 0–1 时按比例（0.55 → 55%），否则按百分数（55 → 55%）。
   */
  weight: number;
};

export type PreviewGenreRow = {
  name: string;
  /** `null` 表示没有 mix，禁止显示百分号。 */
  percent: number | null;
  /** 来自 `genre_mix` 或本地 mock 时，hover 才显示 “AI estimated”。 */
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
 * 把权重收成整数百分比。
 *
 * @param weight 单条权重
 * @param fractional 整组是否按 0–1 比例解释
 */
export function genreMixPercent(weight: number, fractional: boolean): number {
  if (!Number.isFinite(weight)) return 0;
  const pct = fractional ? weight * 100 : weight;
  return Math.max(0, Math.round(pct));
}

/**
 * Preview 要画的 Genre 行。有两条及以上 `genre_mix` 时按权重降序并带百分比；
 * 只有一条权重时只显示名称。没有 mix 时也只显示名称。
 * mock 仅在没有 mix、开关打开、且至少两个类型时补一组 5% 步进的百分比。
 *
 * @param input 已规范化的类型名，以及可选 mix
 */
export function previewGenreRows(input: {
  genres: string[];
  genreMix?: GenreMixEntry[] | null;
  mockEnabled: boolean;
}): PreviewGenreRow[] {
  const mix = sanitizeMix(input.genreMix);
  if (mix.length === 1) {
    return [{ name: mix[0]?.genre ?? '', percent: null, estimated: false }];
  }
  if (mix.length > 1) {
    const fractional = mix.every((entry) => entry.weight >= 0 && entry.weight <= 1);
    return [...mix]
      .sort((a, b) => b.weight - a.weight)
      .map((entry) => ({
        name: entry.genre,
        percent: genreMixPercent(entry.weight, fractional),
        estimated: true,
      }));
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
 * 丢掉空名称和非数字权重。
 *
 * @param genreMix 影片上的可选字段
 */
function sanitizeMix(genreMix: GenreMixEntry[] | null | undefined): GenreMixEntry[] {
  if (!genreMix || genreMix.length === 0) return [];
  return genreMix.filter(
    (entry) => entry.genre.trim().length > 0 && Number.isFinite(entry.weight),
  );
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

/**
 * 把库里的 `genre_mix` 收成侧栏能画的 `{ weights, confidence }`。
 * 缺字段、空值或形状不对时返回 null，调用方只显示类型名。
 */

export type GenreMixWeight = {
  genre: string;
  weight: number;
};

export type GenreMixView = {
  weights: GenreMixWeight[];
  confidence: 'high' | 'low';
};

export type GenreDisplayRow = {
  name: string;
  /** `null` 表示这一行不显示百分比。 */
  percent: number | null;
  /** 为 true 时，hover 才显示 AI ESTIMATED。 */
  estimated: boolean;
};

/**
 * @param raw 数据库 `genre_mix` 原值。数组、空对象和坏权重都视为没有 mix。
 */
export function parseGenreMix(raw: unknown): GenreMixView | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const record = raw as Record<string, unknown>;
  const confidence = record.confidence;
  if (confidence !== 'high' && confidence !== 'low') return null;
  if (!Array.isArray(record.weights) || record.weights.length === 0) return null;
  const weights: GenreMixWeight[] = [];
  for (const item of record.weights) {
    if (!item || typeof item !== 'object' || Array.isArray(item)) return null;
    const entry = item as Record<string, unknown>;
    const genre = typeof entry.genre === 'string' ? entry.genre.trim() : '';
    if (!genre) return null;
    if (typeof entry.weight !== 'number' || !Number.isFinite(entry.weight)) return null;
    weights.push({ genre, weight: entry.weight });
  }
  return { weights, confidence };
}

/**
 * 侧栏要画的类型行。
 * 高置信且至少两个类型才显示百分比；低置信、单类型、或 mix 不可用时只留名称。
 *
 * @param genres 影片自己的 genre 列表
 * @param genreMix 已解析的客户端对象；没有则传 null
 */
export function genreDisplayRows(genres: readonly string[], genreMix: GenreMixView | null | undefined): GenreDisplayRow[] {
  const names = uniqueNames(genres);
  const weights = genreMix?.weights ?? [];
  const showPercents = genreMix?.confidence === 'high' && weights.length >= 2 && names.length >= 2;
  if (!showPercents) {
    const fallback = names.length > 0 ? names : weights.map((item) => item.genre);
    return fallback.map((name) => ({ name, percent: null, estimated: false }));
  }
  return [...weights]
    .sort((left, right) => right.weight - left.weight || left.genre.localeCompare(right.genre))
    .map((item) => ({ name: item.genre, percent: item.weight, estimated: true }));
}

/**
 * @param genres 原始 genre 文案
 */
function uniqueNames(genres: readonly string[]): string[] {
  const seen = new Set<string>();
  const names: string[] = [];
  for (const raw of genres) {
    if (typeof raw !== 'string') continue;
    const name = raw.trim();
    if (!name || seen.has(name)) continue;
    seen.add(name);
    names.push(name);
  }
  return names;
}

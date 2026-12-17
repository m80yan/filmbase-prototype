import { createHash } from 'node:crypto';

/** 生成契约版本。改 prompt 或归一化规则时递增，使 input_hash 失效。 */
export const PROMPT_VERSION = 'genre-mix-v1';

/** 两家不同家族的投票模型。名字写死，调用方不得替换。 */
export const MODELS = [
  { name: 'grok-4.7', provider: 'xai' },
  { name: 'gemini-3.8-flash', provider: 'google' },
] as const;

export type GenreMixModelName = (typeof MODELS)[number]['name'];

/** 单个模型对一个 genre 的强度分。 */
export type ScoreMap = Record<string, number>;

export type GenreMixWeight = {
  genre: string;
  weight: number;
};

/**
 * 落库对象。`genre_mix` 本身必须是对象，不能是数组。
 * UI 只读 `weights` 与 `confidence`。
 */
export type GenreMix = {
  weights: GenreMixWeight[];
  strengths: Record<string, ScoreMap>;
  confidence: 'high' | 'low';
  models: { name: string; provider: string; version: string }[];
  prompt_version: string;
  generated_at: string;
  input_hash: string;
  manual_override: boolean;
  generation: 'single_genre' | 'dual_model';
};

/** 送给模型的影片字段。故意没有评分。 */
export type FilmInput = {
  movieId: string;
  title: string;
  year: number;
  genres: string[];
  plot: string;
  tagline: string;
};

/**
 * 去掉空白和重复 genre，保留首次出现的顺序。
 *
 * @param genres 源数据里的 genre 列表
 */
export function normalizeGenres(
  genres: readonly unknown[],
): { ok: true; genres: string[] } | { ok: false; reason: string } {
  const out: string[] = [];
  const seen = new Set<string>();
  for (const raw of genres) {
    if (typeof raw !== 'string') return { ok: false, reason: 'genre_type' };
    const genre = raw.trim();
    if (!genre) return { ok: false, reason: 'blank_genre' };
    if (seen.has(genre)) continue;
    seen.add(genre);
    out.push(genre);
  }
  if (out.length === 0) return { ok: false, reason: 'no_genres' };
  return { ok: true, genres: out };
}

/**
 * 用片名 id 做确定性洗牌，避免模型被源数据的 genre 顺序锚定。
 * `swap` 把洗牌结果整表对调，供稳定性抽测。
 *
 * @param genres 候选 genre
 * @param movieId 影片 id
 * @param swap 是否对调顺序
 */
export function shuffleGenres(genres: readonly string[], movieId: string, swap: boolean): string[] {
  const ordered = genres.slice();
  let state = fnv1a(movieId) || 1;
  for (let index = ordered.length - 1; index > 0; index -= 1) {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    const swapIndex = state % (index + 1);
    const current = ordered[index];
    ordered[index] = ordered[swapIndex];
    ordered[swapIndex] = current;
  }
  if (swap) ordered.reverse();
  return ordered;
}

/**
 * 拼打分 prompt。百分比由代码稍后计算，模型只打 0–10 强度分。
 *
 * @param film 影片输入
 * @param orderedGenres 已经按影片 id 洗过的候选 genre
 */
export function buildPrompt(film: FilmInput, orderedGenres: readonly string[]): string {
  const synopsis = film.plot.trim() ? film.plot.trim() : '(none)';
  const tagline = film.tagline.trim() ? film.tagline.trim() : '(none)';
  const genreLines = orderedGenres.map((genre, index) => `${index + 1}. ${genre}`).join('\n');
  return [
    'Score how strongly each candidate genre dominates the viewing experience of this film.',
    'Dominance share means each genre\'s share of the viewing experience. Percentages are computed later in 5% steps. Do not output percentages, ranks, or weights.',
    'Score every candidate genre independently from 0 to 10, and give one evidence sentence for each score.',
    'Calibration anchors:',
    '- A film that is purely one genre scores that genre 9-10.',
    '- In a hybrid, the primary genre scores 7-8 and a secondary genre scores 5-7.',
    '- A genre that is only incidental scores 0-4.',
    'Use only the candidate genres below. Do not add, drop, or rename a genre. Copy each genre string exactly.',
    '',
    `Title: ${film.title}`,
    `Year: ${film.year}`,
    `Synopsis: ${synopsis}`,
    `Tagline: ${tagline}`,
    'Candidate genres, in this order:',
    genreLines,
  ].join('\n');
}

/**
 * 输入哈希。片名、年份、genre、简介、tagline 或 prompt 版本变了才会重算。
 *
 * @param film 已规范化的影片输入
 */
export function inputHash(film: FilmInput): string {
  const payload = JSON.stringify({
    movie_id: film.movieId,
    title: film.title,
    year: film.year,
    genres: film.genres,
    plot: film.plot,
    tagline: film.tagline,
    prompt_version: PROMPT_VERSION,
  });
  return createHash('sha256').update(payload).digest('hex');
}

/**
 * 解析模型文本。允许包一层 markdown fence，其余交给 schema 校验。
 *
 * @param text 模型原始文本
 */
export function parseModelJson(text: string): unknown {
  const trimmed = text.trim();
  const fenced = trimmed.match(/^```(?:json)?\s*([\s\S]*?)\s*```$/);
  return JSON.parse(fenced ? fenced[1] : trimmed);
}

/**
 * 校验一份模型输出。候选 genre 必须恰好各出现一次，强度必须落在 0–10。
 *
 * @param candidates 本次送给模型的 genre
 * @param payload 解析后的 JSON
 */
export function validateScorePayload(
  candidates: readonly string[],
  payload: unknown,
):
  | { ok: true; scores: ScoreMap; evidence: Record<string, string> }
  | { ok: false; reason: string } {
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
    return { ok: false, reason: 'payload_not_object' };
  }
  const record = payload as Record<string, unknown>;
  const keys = Object.keys(record);
  if (keys.length !== 1 || keys[0] !== 'scores' || !Array.isArray(record.scores)) {
    return { ok: false, reason: 'scores_shape' };
  }
  if (record.scores.length !== candidates.length) return { ok: false, reason: 'score_count' };

  const expected = new Set(candidates);
  const seen = new Set<string>();
  const scores: ScoreMap = {};
  const evidence: Record<string, string> = {};
  for (const item of record.scores) {
    if (!item || typeof item !== 'object' || Array.isArray(item)) {
      return { ok: false, reason: 'score_item' };
    }
    const row = item as Record<string, unknown>;
    const rowKeys = Object.keys(row).sort().join(',');
    if (rowKeys !== 'evidence,genre,strength') return { ok: false, reason: 'score_keys' };
    if (typeof row.genre !== 'string' || !expected.has(row.genre) || seen.has(row.genre)) {
      return { ok: false, reason: 'genre_mismatch' };
    }
    if (
      typeof row.strength !== 'number' ||
      !Number.isFinite(row.strength) ||
      row.strength < 0 ||
      row.strength > 10
    ) {
      return { ok: false, reason: 'strength_range' };
    }
    if (typeof row.evidence !== 'string') return { ok: false, reason: 'evidence' };
    const sentence = row.evidence.trim();
    if (sentence.length < 1 || sentence.length > 400) return { ok: false, reason: 'evidence' };
    seen.add(row.genre);
    scores[row.genre] = row.strength;
    evidence[row.genre] = sentence;
  }
  if (seen.size !== expected.size) return { ok: false, reason: 'genre_mismatch' };
  return { ok: true, scores, evidence };
}

/**
 * 把两模型强度的均值归一化到 5% 步进，并用最大余数法凑满 100。
 * 强度和不是正数时返回 null，调用方不得编造权重。
 *
 * @param genres 源 genre，顺序不影响结果
 * @param means 每个 genre 的两模型均值
 */
export function weightsFromMeans(
  genres: readonly string[],
  means: ScoreMap,
): GenreMixWeight[] | null {
  if (genres.length === 0) return null;
  const raw = genres.map((genre) => means[genre]);
  if (raw.some((value) => typeof value !== 'number' || !Number.isFinite(value) || value < 0)) {
    return null;
  }
  const sum = raw.reduce((total, value) => total + value, 0);
  if (!(sum > 0)) return null;

  const exactUnits = raw.map((value) => (value / sum) * 20);
  const baseUnits = exactUnits.map((unit) => Math.floor(unit + 1e-10));
  let leftover = 20 - baseUnits.reduce((total, unit) => total + unit, 0);
  if (leftover < 0 || leftover > genres.length) return null;

  const ranked = genres
    .map((genre, index) => ({
      index,
      remainder: exactUnits[index] - baseUnits[index],
      mean: raw[index],
      genre,
    }))
    .sort(
      (left, right) =>
        right.remainder - left.remainder ||
        right.mean - left.mean ||
        left.genre.localeCompare(right.genre),
    );
  const units = baseUnits.slice();
  for (let extra = 0; extra < leftover; extra += 1) {
    units[ranked[extra].index] += 1;
  }

  return genres
    .map((genre, index) => ({ genre, weight: units[index] * 5, mean: raw[index] }))
    .sort(
      (left, right) =>
        right.weight - left.weight || right.mean - left.mean || left.genre.localeCompare(right.genre),
    )
    .map(({ genre, weight }) => ({ genre, weight }));
}

/** 一条把置信度打成 low 的原因。平局和不到 1 分的领先不算第一名分歧。 */
export type ConfidenceFinding =
  | { type: 'gap'; genre: string; left: number; right: number }
  | { type: 'first'; leftGenre: string; rightGenre: string; leftLead: number; rightLead: number };

/**
 * 低置信只在两种情况下出现：任一 genre 的两模型分差大于 2.5，或两边都有
 * 明确第一名、第一名不是同一个，且各自至少领先第二名 1 分。
 * 平分没有明确第一名。名次在第一名之下的变化不算分歧。
 *
 * @param genres 候选 genre
 * @param leftScores 第一模型的强度
 * @param rightScores 第二模型的强度
 */
export function confidenceFindings(
  genres: readonly string[],
  leftScores: ScoreMap,
  rightScores: ScoreMap,
): ConfidenceFinding[] {
  const findings: ConfidenceFinding[] = [];
  for (const genre of genres) {
    const left = leftScores[genre];
    const right = rightScores[genre];
    if (Math.abs(left - right) > 2.5) findings.push({ type: 'gap', genre, left, right });
  }
  const leftLeader = clearLeader(genres, leftScores);
  const rightLeader = clearLeader(genres, rightScores);
  if (leftLeader && rightLeader && leftLeader.genre !== rightLeader.genre) {
    findings.push({
      type: 'first',
      leftGenre: leftLeader.genre,
      rightGenre: rightLeader.genre,
      leftLead: leftLeader.lead,
      rightLead: rightLeader.lead,
    });
  }
  return findings;
}

/**
 * @param genres 候选 genre
 * @param leftScores 第一模型的强度
 * @param rightScores 第二模型的强度
 */
export function confidenceFor(
  genres: readonly string[],
  leftScores: ScoreMap,
  rightScores: ScoreMap,
): 'high' | 'low' {
  return confidenceFindings(genres, leftScores, rightScores).length > 0 ? 'low' : 'high';
}

/**
 * 单 genre 片不调用模型，权重直接记 100。
 *
 * @param film 只有一个 genre 的影片
 * @param generatedAt ISO 时间
 */
export function singleGenreMix(film: FilmInput, generatedAt: string): GenreMix {
  const strengths: Record<string, ScoreMap> = {};
  for (const model of MODELS) strengths[model.name] = {};
  return {
    weights: [{ genre: film.genres[0], weight: 100 }],
    strengths,
    confidence: 'high',
    models: MODELS.map((model) => ({ name: model.name, provider: model.provider, version: model.name })),
    prompt_version: PROMPT_VERSION,
    generated_at: generatedAt,
    input_hash: inputHash(film),
    manual_override: false,
    generation: 'single_genre',
  };
}

/**
 * 用两模型的原始强度合成一条 `genre_mix`。合成失败时返回 null。
 *
 * @param film 影片输入
 * @param modelScores 模型名到强度表
 * @param generatedAt ISO 时间
 */
export function buildDualMix(
  film: FilmInput,
  modelScores: Record<string, ScoreMap>,
  generatedAt: string,
): GenreMix | null {
  const left = modelScores[MODELS[0].name];
  const right = modelScores[MODELS[1].name];
  if (!left || !right) return null;
  const means: ScoreMap = {};
  for (const genre of film.genres) means[genre] = (left[genre] + right[genre]) / 2;
  const weights = weightsFromMeans(film.genres, means);
  if (!weights) return null;
  return {
    weights,
    strengths: {
      [MODELS[0].name]: left,
      [MODELS[1].name]: right,
    },
    confidence: confidenceFor(film.genres, left, right),
    models: MODELS.map((model) => ({ name: model.name, provider: model.provider, version: model.name })),
    prompt_version: PROMPT_VERSION,
    generated_at: generatedAt,
    input_hash: inputHash(film),
    manual_override: false,
    generation: 'dual_model',
  };
}

/**
 * 日志和错误正文里的 key 形片段替换掉。
 *
 * @param text 可能含密钥的文本
 */
export function redactSecrets(text: string): string {
  return text
    .replace(/xai-[A-Za-z0-9_-]+/g, 'xai-[redacted]')
    .replace(/AIza[0-9A-Za-z_-]+/g, 'AIza[redacted]');
}

/**
 * 只有唯一最高分、且比第二名至少高 1 分时，才算明确第一名。
 * 并列最高分返回 null，不按字母挑一个赢家。
 *
 * @param genres 候选 genre
 * @param scores 强度表
 */
function clearLeader(
  genres: readonly string[],
  scores: ScoreMap,
): { genre: string; lead: number } | null {
  if (genres.length < 2) return null;
  let top = Number.NEGATIVE_INFINITY;
  let second = Number.NEGATIVE_INFINITY;
  let topGenre: string | null = null;
  let topCount = 0;
  for (const genre of genres) {
    const value = scores[genre];
    if (value > top) {
      second = top;
      top = value;
      topGenre = genre;
      topCount = 1;
    } else if (value === top) {
      topCount += 1;
    } else if (value > second) {
      second = value;
    }
  }
  if (!topGenre || topCount !== 1) return null;
  const lead = top - second;
  if (lead >= 1) return { genre: topGenre, lead };
  return null;
}

/**
 * FNV-1a 32 位，给洗牌一个稳定种子。
 *
 * @param text 种子文本
 */
function fnv1a(text: string): number {
  let hash = 0x811c9dc5;
  for (let index = 0; index < text.length; index += 1) {
    hash ^= text.charCodeAt(index);
    hash = Math.imul(hash, 0x01000193);
  }
  return hash >>> 0;
}

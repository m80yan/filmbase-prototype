/**
 * 为片库生成 genre_mix。
 *
 * 启动时读取仓库根目录 `.env.genre`（XAI_API_KEY、GEMINI_API_KEY）和 `.env`
 * （Supabase URL / anon key）。不打印、不写日志、不提交这些值。
 *
 * 用法：
 *   node scripts/generate-genre-mix.ts --dry-run 5
 *   node scripts/generate-genre-mix.ts --write --limit 20
 *   node scripts/generate-genre-mix.ts --write --force
 *   node scripts/generate-genre-mix.ts --dry-run 10 --swap-order
 *
 * `--dry-run` 只打分并写本地缓存，不写数据库。`--write` 才会 PATCH `genre_mix`。
 * 生产迁移未应用时，`--write` 会在调用模型之前退出。
 */
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  MODELS,
  buildDualMix,
  buildPrompt,
  inputHash,
  normalizeGenres,
  parseModelJson,
  redactSecrets,
  shuffleGenres,
  singleGenreMix,
  validateScorePayload,
  type FilmInput,
  type GenreMix,
  type ScoreMap,
} from '../src/lib/genreMix.ts';

const TABLE = 'filmbase_public_movies';
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const CACHE_DIR = path.join(ROOT, 'scripts', '.genre-mix-cache');
const XAI_URL = 'https://api.x.ai/v1/chat/completions';
const GEMINI_URL =
  'https://generativelanguage.googleapis.com/v1beta/models/gemini-3.8-flash:generateContent';
const SCHEMA_ATTEMPTS = 3;
const HTTP_ATTEMPTS = 5;

const XAI_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['scores'],
  properties: {
    scores: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['genre', 'strength', 'evidence'],
        properties: {
          genre: { type: 'string' },
          strength: { type: 'number', minimum: 0, maximum: 10 },
          evidence: { type: 'string' },
        },
      },
    },
  },
};

const GEMINI_SCHEMA = {
  type: 'OBJECT',
  required: ['scores'],
  properties: {
    scores: {
      type: 'ARRAY',
      items: {
        type: 'OBJECT',
        required: ['genre', 'strength', 'evidence'],
        properties: {
          genre: { type: 'STRING' },
          strength: { type: 'NUMBER' },
          evidence: { type: 'STRING' },
        },
      },
    },
  },
};

type Usage = {
  input_tokens: number;
  output_tokens: number;
  reasoning_tokens: number;
};

type ModelCache = {
  ok: boolean;
  scores?: ScoreMap;
  evidence?: Record<string, string>;
  usage: Usage;
  attempts: number;
  version?: string;
  error?: string;
};

type FilmCache = {
  input_hash: string;
  movie_id: string;
  title: string;
  year: number;
  genres: string[];
  shuffled_genres: string[];
  models: Record<string, ModelCache>;
  genre_mix?: GenreMix;
  error?: string;
};

type ExistingRow = {
  movie_id: string;
  genre_mix: GenreMix | null;
};

type FilmResult = {
  movie_id: string;
  title: string;
  year: number;
  status: 'ok' | 'failed' | 'skipped';
  reason?: string;
  cache?: FilmCache;
};

const requestFlags = {
  grokReasoningEffort: true,
  geminiThinkingLow: true,
};

class FatalRunError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'FatalRunError';
  }
}

/**
 * 读 KEY=VALUE 文件。不打印值。
 *
 * @param filePath 环境文件绝对路径
 */
async function readEnvFile(filePath: string): Promise<Record<string, string>> {
  const text = await readFile(filePath, 'utf8');
  const values: Record<string, string> = {};
  for (const line of text.split('\n')) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#') || !trimmed.includes('=')) continue;
    const separator = trimmed.indexOf('=');
    let key = trimmed.slice(0, separator).trim();
    if (key.startsWith('export ')) key = key.slice('export '.length).trim();
    let value = trimmed.slice(separator + 1).trim();
    if (value.length >= 2 && (value[0] === '"' || value[0] === "'") && value[0] === value.at(-1)) {
      value = value.slice(1, -1);
    }
    values[key] = value;
  }
  return values;
}

/**
 * 长度或前缀不对就停，避免带着坏 key 发请求。
 *
 * @param name 变量名
 * @param value 变量值
 * @param prefix 期望前缀
 * @param minLength 最短长度
 * @param maxLength 最长长度
 */
function requireKey(name: string, value: string | undefined, prefix: string, minLength: number, maxLength: number): string {
  if (
    !value ||
    value.length < minLength ||
    value.length > maxLength ||
    !value.startsWith(prefix) ||
    /\s/.test(value)
  ) {
    console.error(`${name} is missing or has an unexpected length. Stop.`);
    process.exit(2);
  }
  return value;
}

/**
 * @param argv 命令行参数
 */
function parseArgs(argv: readonly string[]) {
  const dryRunIndex = argv.indexOf('--dry-run');
  const limitIndex = argv.indexOf('--limit');
  const stabilityIndex = argv.indexOf('--stability');
  const dryRun = dryRunIndex >= 0 ? Number(argv[dryRunIndex + 1]) : undefined;
  const limit = limitIndex >= 0 ? Number(argv[limitIndex + 1]) : undefined;
  const stability = stabilityIndex >= 0 ? Number(argv[stabilityIndex + 1]) : undefined;
  const cacheOnly = argv.includes('--cache-only');
  if (argv.includes('--help')) {
    console.log(
      'Usage: node scripts/generate-genre-mix.ts --dry-run N | --cache-only | --write [--limit N] [--force] [--swap-order] | --stability N',
    );
    process.exit(0);
  }
  if ((dryRunIndex >= 0 && !Number.isInteger(dryRun)) || (dryRun !== undefined && dryRun <= 0)) {
    console.error('--dry-run needs a positive integer.');
    process.exit(2);
  }
  if ((limitIndex >= 0 && !Number.isInteger(limit)) || (limit !== undefined && limit <= 0)) {
    console.error('--limit needs a positive integer.');
    process.exit(2);
  }
  if ((stabilityIndex >= 0 && !Number.isInteger(stability)) || (stability !== undefined && stability <= 0)) {
    console.error('--stability needs a positive integer.');
    process.exit(2);
  }
  const write = argv.includes('--write');
  if (dryRun === undefined && !write && !cacheOnly && stability === undefined) {
    console.error('Refusing to run. Pass --dry-run N, --cache-only, --write, or --stability N.');
    process.exit(2);
  }
  const cap = cacheOnly || stability !== undefined ? undefined : (dryRun ?? limit);
  return {
    dryRun: dryRun !== undefined || cacheOnly,
    cacheOnly,
    write: write && dryRun === undefined && !cacheOnly && stability === undefined,
    limit: cap,
    force: argv.includes('--force'),
    swapOrder: argv.includes('--swap-order'),
    stability,
  };
}

/**
 * @param max 同时在飞的请求上限
 */
function createLimiter(max: number) {
  let active = 0;
  const queue: Array<() => void> = [];
  return function limit<T>(task: () => Promise<T>): Promise<T> {
    return new Promise<T>((resolve, reject) => {
      const start = () => {
        active += 1;
        task().then(resolve, reject).finally(() => {
          active -= 1;
          const next = queue.shift();
          if (next) next();
        });
      };
      if (active < max) start();
      else queue.push(start);
    });
  };
}

/**
 * @param ms 等待毫秒
 */
function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * @param value 未知数字
 */
function numberOrZero(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : 0;
}

/**
 * @param url 请求地址
 * @param headers 不含密钥日志的请求头
 * @param body JSON body
 */
async function postJson(url: string, headers: Record<string, string>, body: unknown): Promise<{ status: number; body: string }> {
  try {
    const response = await fetch(url, {
      method: 'POST',
      headers: { 'content-type': 'application/json', ...headers },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(180_000),
    });
    return { status: response.status, body: await response.text() };
  } catch (error) {
    const message = error instanceof Error ? error.message : 'fetch_failed';
    return { status: 599, body: redactSecrets(message) };
  }
}

/**
 * 429 / 5xx / 网络错误指数退避。其它状态原样返回。
 *
 * @param url 请求地址
 * @param headers 请求头
 * @param body JSON body
 */
async function postWithBackoff(
  url: string,
  headers: Record<string, string>,
  body: unknown,
): Promise<{ status: number; body: string }> {
  let delay = 1000;
  let last = { status: 599, body: 'no_attempt' };
  for (let attempt = 0; attempt < HTTP_ATTEMPTS; attempt += 1) {
    last = await postJson(url, headers, body);
    const retry = last.status === 429 || last.status >= 500;
    if (!retry || attempt === HTTP_ATTEMPTS - 1) return last;
    await sleep(delay);
    delay *= 2;
  }
  return last;
}

/**
 * @param status HTTP 状态
 * @param body 响应正文
 */
function fatalReason(status: number, body: string): string | null {
  const text = redactSecrets(body).slice(0, 240);
  if (status === 401 || status === 402 || status === 403) return `auth_failed status=${status} ${text}`;
  if (status === 404) return `model_not_found status=${status} ${text}`;
  if (status === 400 && /model.*(not found|does not exist|unsupported|invalid)/i.test(body)) {
    return `model_rejected status=${status} ${text}`;
  }
  return null;
}

/**
 * @param body 400 正文
 */
function adaptRejectedParameter(body: string): boolean {
  if (/reasoning_effort/i.test(body) && requestFlags.grokReasoningEffort) {
    requestFlags.grokReasoningEffort = false;
    return true;
  }
  if (/thinking/i.test(body) && requestFlags.geminiThinkingLow) {
    requestFlags.geminiThinkingLow = false;
    return true;
  }
  return false;
}

/**
 * @param payload xAI 响应
 */
function readGrok(payload: unknown): { content: string; usage: Usage; version: string } | { error: string } {
  if (!payload || typeof payload !== 'object') return { error: 'grok_payload' };
  const record = payload as {
    model?: unknown;
    choices?: Array<{ message?: { content?: unknown } }>;
    usage?: {
      prompt_tokens?: unknown;
      completion_tokens?: unknown;
      completion_tokens_details?: { reasoning_tokens?: unknown };
    };
  };
  const content = record.choices?.[0]?.message?.content;
  if (typeof content !== 'string' || !content.trim()) return { error: 'grok_content' };
  return {
    content,
    version: typeof record.model === 'string' ? record.model : 'grok-4.7',
    usage: {
      input_tokens: numberOrZero(record.usage?.prompt_tokens),
      output_tokens: numberOrZero(record.usage?.completion_tokens),
      reasoning_tokens: numberOrZero(record.usage?.completion_tokens_details?.reasoning_tokens),
    },
  };
}

/**
 * @param payload Gemini 响应
 */
function readGemini(payload: unknown): { content: string; usage: Usage; version: string } | { error: string } {
  if (!payload || typeof payload !== 'object') return { error: 'gemini_payload' };
  const record = payload as {
    modelVersion?: unknown;
    candidates?: Array<{ content?: { parts?: Array<{ text?: unknown; thought?: unknown }> } }>;
    usageMetadata?: {
      promptTokenCount?: unknown;
      candidatesTokenCount?: unknown;
      thoughtsTokenCount?: unknown;
    };
  };
  const parts = record.candidates?.[0]?.content?.parts ?? [];
  const content = parts
    .filter((part) => part.thought !== true && typeof part.text === 'string')
    .map((part) => part.text as string)
    .join('');
  if (!content.trim()) return { error: 'gemini_content' };
  const thoughts = numberOrZero(record.usageMetadata?.thoughtsTokenCount);
  return {
    content,
    version: typeof record.modelVersion === 'string' ? record.modelVersion : 'gemini-3.8-flash',
    usage: {
      input_tokens: numberOrZero(record.usageMetadata?.promptTokenCount),
      output_tokens: numberOrZero(record.usageMetadata?.candidatesTokenCount) + thoughts,
      reasoning_tokens: thoughts,
    },
  };
}

/**
 * @param usage 累加前
 * @param extra 本次用量
 */
function addUsage(usage: Usage, extra: Usage): Usage {
  return {
    input_tokens: usage.input_tokens + extra.input_tokens,
    output_tokens: usage.output_tokens + extra.output_tokens,
    reasoning_tokens: usage.reasoning_tokens + extra.reasoning_tokens,
  };
}

/**
 * 一个模型打一次分。schema 失败最多再试 2 次。用量含失败尝试。
 *
 * @param modelName 模型名
 * @param apiKey 对应厂商的 key
 * @param prompt 打分 prompt
 * @param candidates 候选 genre
 * @param limit 全局并发闸门
 */
async function scoreWithModel(
  modelName: string,
  apiKey: string,
  prompt: string,
  candidates: readonly string[],
  limit: <T>(task: () => Promise<T>) => Promise<T>,
): Promise<ModelCache> {
  const cache: ModelCache = {
    ok: false,
    usage: { input_tokens: 0, output_tokens: 0, reasoning_tokens: 0 },
    attempts: 0,
  };
  let lastError = 'no_attempt';
  for (let attempt = 0; attempt < SCHEMA_ATTEMPTS; attempt += 1) {
    cache.attempts += 1;
    const response = await limit(async () => {
      const first = await postModel(modelName, apiKey, prompt);
      if (first.status === 400 && adaptRejectedParameter(first.body)) {
        return postModel(modelName, apiKey, prompt);
      }
      return first;
    });
    const reason = fatalReason(response.status, response.body);
    if (reason) throw new FatalRunError(reason);
    if (response.status !== 200) {
      lastError = `http_${response.status} ${redactSecrets(response.body).slice(0, 180)}`;
      break;
    }
    let payload: unknown;
    try {
      payload = JSON.parse(response.body);
    } catch {
      lastError = 'response_not_json';
      continue;
    }
    const read = modelName === 'grok-4.7' ? readGrok(payload) : readGemini(payload);
    if ('error' in read) {
      lastError = read.error;
      continue;
    }
    cache.usage = addUsage(cache.usage, read.usage);
    cache.version = read.version;
    let parsed: unknown;
    try {
      parsed = parseModelJson(read.content);
    } catch {
      lastError = 'content_not_json';
      continue;
    }
    const validated = validateScorePayload(candidates, parsed);
    if (validated.ok === false) {
      lastError = validated.reason;
      continue;
    }
    cache.ok = true;
    cache.scores = validated.scores;
    cache.evidence = validated.evidence;
    delete cache.error;
    return cache;
  }
  cache.ok = false;
  cache.error = lastError;
  return cache;
}

/**
 * @param modelName 模型名
 * @param apiKey 厂商 key
 * @param prompt 打分 prompt
 */
function postModel(modelName: string, apiKey: string, prompt: string) {
  if (modelName === 'grok-4.7') {
    const body: Record<string, unknown> = {
      model: 'grok-4.7',
      temperature: 0,
      messages: [{ role: 'user', content: prompt }],
      response_format: {
        type: 'json_schema',
        json_schema: { name: 'genre_strengths', strict: true, schema: XAI_SCHEMA },
      },
    };
    if (requestFlags.grokReasoningEffort) body.reasoning_effort = 'low';
    return postWithBackoff(XAI_URL, { authorization: `Bearer ${apiKey}` }, body);
  }
  const generationConfig: Record<string, unknown> = {
    responseMimeType: 'application/json',
    responseSchema: GEMINI_SCHEMA,
  };
  if (requestFlags.geminiThinkingLow) generationConfig.thinkingConfig = { thinkingLevel: 'LOW' };
  return postWithBackoff(
    GEMINI_URL,
    { 'x-goog-api-key': apiKey },
    {
      contents: [{ role: 'user', parts: [{ text: prompt }] }],
      generationConfig,
    },
  );
}

/**
 * @param supabaseUrl 项目 URL
 * @param anonKey anon key
 * @param queryPath 已编码的查询路径
 */
async function supabaseFetch(supabaseUrl: string, anonKey: string, queryPath: string, init?: RequestInit) {
  const response = await fetch(`${supabaseUrl}${queryPath}`, {
    ...init,
    headers: {
      apikey: anonKey,
      authorization: `Bearer ${anonKey}`,
      accept: 'application/json',
      ...(init?.headers ?? {}),
    },
  });
  return response;
}

const cacheWriteTails = new Map<string, Promise<void>>();

/**
 * 同一部片的两个模型会同时写缓存。排队写，并用独立临时文件，避免互相覆盖临时名。
 *
 * @param filePath 缓存路径
 * @param cache 缓存内容
 */
function writeCache(filePath: string, cache: FilmCache): Promise<void> {
  const previous = cacheWriteTails.get(filePath) ?? Promise.resolve();
  const next = previous
    .catch(() => undefined)
    .then(async () => {
      await mkdir(CACHE_DIR, { recursive: true });
      const temporary = `${filePath}.${process.pid}.${Math.random().toString(16).slice(2)}.tmp`;
      await writeFile(temporary, `${JSON.stringify(cache, null, 2)}\n`);
      await rename(temporary, filePath);
    });
  cacheWriteTails.set(filePath, next);
  return next;
}

/**
 * @param movieId 影片 id
 * @param swapOrder 是否顺序对调
 */
function cachePath(movieId: string, swapOrder: boolean): string {
  const safe = movieId.replace(/[^A-Za-z0-9_-]/g, '_');
  return path.join(CACHE_DIR, `${safe}${swapOrder ? '.swap' : ''}.json`);
}

/**
 * 批量打分前先确认 Gemini 可用。402/401 时立刻停，避免 Grok 缓存命中后还空跑。
 *
 * @param _xaiKey xAI key。Gemini 通过后才打这一发，避免额度用尽时还消耗 Grok。
 * @param geminiKey Gemini key
 */
async function assertProvidersUsable(_xaiKey: string, geminiKey: string): Promise<void> {
  const gemini = await postWithBackoff(
    GEMINI_URL,
    { 'x-goog-api-key': geminiKey },
    { contents: [{ role: 'user', parts: [{ text: 'Reply with the word ok.' }] }] },
  );
  const geminiReason = fatalReason(gemini.status, gemini.body);
  if (geminiReason || gemini.status !== 200) {
    console.error(geminiReason ?? `gemini-3.8-flash preflight status=${gemini.status}. Stop.`);
    process.exit(3);
  }
  console.error('gemini-3.8-flash preflight ok');

  const grok = await postWithBackoff(
    XAI_URL,
    { authorization: `Bearer ${_xaiKey}` },
    {
      model: 'grok-4.7',
      temperature: 0,
      messages: [{ role: 'user', content: 'Reply with the word ok.' }],
    },
  );
  const grokReason = fatalReason(grok.status, grok.body);
  if (grokReason || grok.status !== 200) {
    console.error(grokReason ?? `grok-4.7 preflight status=${grok.status}. Stop.`);
    process.exit(3);
  }
  console.error('grok-4.7 preflight ok');
}

const STABILITY_SEED = 'genre-mix-stability-2026-12-16';

/**
 * 用固定种子打乱混合片，抽测名单可复现。
 *
 * @param films 全部影片
 * @param count 抽取数量
 */
function sampleHybrids(films: readonly FilmInput[], count: number): FilmInput[] {
  const pool = films.filter((film) => film.genres.length >= 2).sort((left, right) => left.movieId.localeCompare(right.movieId));
  let state = 0x811c9dc5;
  for (let index = 0; index < STABILITY_SEED.length; index += 1) {
    state ^= STABILITY_SEED.charCodeAt(index);
    state = Math.imul(state, 0x01000193);
  }
  state >>>= 0;
  if (state === 0) state = 1;
  for (let index = pool.length - 1; index > 0; index -= 1) {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    const swapIndex = state % (index + 1);
    const current = pool[index];
    pool[index] = pool[swapIndex];
    pool[swapIndex] = current;
  }
  return pool.slice(0, count);
}

/**
 * @param left 基准权重
 * @param right 重跑权重
 */
function maxWeightDrift(
  left: readonly { genre: string; weight: number }[],
  right: readonly { genre: string; weight: number }[],
): number {
  const rightWeights = new Map(right.map((item) => [item.genre, item.weight]));
  const genres = new Set<string>([...left.map((item) => item.genre), ...right.map((item) => item.genre)]);
  let max = 0;
  for (const genre of genres) {
    const delta = Math.abs((left.find((item) => item.genre === genre)?.weight ?? 0) - (rightWeights.get(genre) ?? 0));
    if (delta > max) max = delta;
  }
  return max;
}

/**
 * 同一批混合片重跑两次：原顺序看 weight 漂移，对调顺序看主次是否还在。
 * 结果写到独立目录，不覆盖全量缓存。
 *
 * @param films 片库
 * @param count 抽测数量
 * @param xaiKey xAI key
 * @param geminiKey Gemini key
 */
async function runStability(films: readonly FilmInput[], count: number, xaiKey: string, geminiKey: string): Promise<void> {
  const sample = sampleHybrids(films, count);
  if (sample.length < count) {
    console.error(`Only ${sample.length} hybrid films are available for stability.`);
    process.exit(2);
  }
  const limit = createLimiter(4);
  const keys: Record<string, string> = { 'grok-4.7': xaiKey, 'gemini-3.8-flash': geminiKey };
  const directory = path.join(CACHE_DIR, 'stability');
  await mkdir(directory, { recursive: true });
  const rows: Array<Record<string, unknown>> = [];
  let cursor = 0;

  /**
   * @param film 抽中的影片
   * @param swap 是否对调 genre 顺序
   */
  async function rescore(film: FilmInput, swap: boolean) {
    const shuffled = shuffleGenres(film.genres, film.movieId, swap);
    const prompt = buildPrompt(film, shuffled);
    const models: Record<string, ModelCache> = {};
    await Promise.all(
      MODELS.map(async (model) => {
        models[model.name] = await scoreWithModel(model.name, keys[model.name], prompt, shuffled, limit);
      }),
    );
    const scores: Record<string, ScoreMap> = {};
    for (const model of MODELS) {
      const entry = models[model.name];
      if (!entry?.ok || !entry.scores) {
        return { ok: false as const, error: entry?.error ?? `${model.name}_missing`, models, shuffled };
      }
      scores[model.name] = entry.scores;
    }
    const mix = buildDualMix(film, scores, new Date().toISOString());
    if (!mix) return { ok: false as const, error: 'could_not_normalize', models, shuffled };
    return { ok: true as const, mix, models, shuffled };
  }

  async function worker() {
    while (cursor < sample.length) {
      const film = sample[cursor];
      cursor += 1;
      const baselinePath = cachePath(film.movieId, false);
      const baseline = JSON.parse(await readFile(baselinePath, 'utf8')) as FilmCache;
      if (!baseline.genre_mix) {
        rows.push({ movie_id: film.movieId, title: film.title, year: film.year, error: 'missing_baseline' });
        continue;
      }
      const same = await rescore(film, false);
      const swapped = await rescore(film, true);
      const fileStem = film.movieId.replace(/[^A-Za-z0-9_-]/g, '_');
      await writeFile(
        path.join(directory, `${fileStem}.json`),
        `${JSON.stringify({ movie_id: film.movieId, same, swapped }, null, 2)}\n`,
      );
      if (!same.ok || !swapped.ok) {
        rows.push({
          movie_id: film.movieId,
          title: film.title,
          year: film.year,
          error: same.ok ? swapped.error : same.error,
          drift_ok: false,
          order_same: false,
        });
        console.error(`${film.movieId} stability fail`);
        continue;
      }
      const drift = maxWeightDrift(baseline.genre_mix.weights, same.mix.weights);
      const orderSame = baseline.genre_mix.weights.map((item) => item.genre).join('|') === swapped.mix.weights.map((item) => item.genre).join('|');
      rows.push({
        movie_id: film.movieId,
        title: film.title,
        year: film.year,
        baseline_weights: baseline.genre_mix.weights,
        rerun_weights: same.mix.weights,
        swap_weights: swapped.mix.weights,
        max_drift: drift,
        drift_ok: drift <= 5,
        order_same: orderSame,
        rerun_usage: usageOf(same.models),
        swap_usage: usageOf(swapped.models),
      });
      console.error(`${film.movieId} stability drift=${drift} order_same=${orderSame}`);
    }
  }

  await Promise.all([worker(), worker()]);
  const driftOk = rows.filter((row) => row.drift_ok === true).length;
  const orderSame = rows.filter((row) => row.order_same === true).length;
  const summary = {
    seed: STABILITY_SEED,
    requested: count,
    completed: rows.length,
    drift_within_5: driftOk,
    drift_within_5_rate: rows.length ? driftOk / rows.length : 0,
    order_unchanged: orderSame,
    order_unchanged_rate: rows.length ? orderSame / rows.length : 0,
    films: rows,
  };
  const summaryPath = path.join(directory, 'summary.json');
  await writeFile(summaryPath, `${JSON.stringify(summary, null, 2)}\n`);
  console.log(JSON.stringify({
    drift_within_5: `${driftOk}/${rows.length}`,
    order_unchanged: `${orderSame}/${rows.length}`,
    report: summaryPath,
  }));
}

/**
 * @param models 两次调用里一个方向的模型缓存
 */
function usageOf(models: Record<string, ModelCache> | undefined) {
  const empty = { input_tokens: 0, output_tokens: 0, reasoning_tokens: 0 };
  if (!models) return { grok: empty, gemini: empty };
  return {
    grok: models['grok-4.7']?.usage ?? empty,
    gemini: models['gemini-3.8-flash']?.usage ?? empty,
  };
}

/**
 * @param args 已解析的参数
 */
async function main() {
  const args = parseArgs(process.argv.slice(2));
  const genreEnv = await readEnvFile(path.join(ROOT, '.env.genre'));
  const appEnv = await readEnvFile(path.join(ROOT, '.env'));
  const xaiKey = requireKey('XAI_API_KEY', genreEnv.XAI_API_KEY, 'xai-', 20, 400);
  const geminiKey = requireKey('GEMINI_API_KEY', genreEnv.GEMINI_API_KEY, 'AIza', 20, 200);
  const supabaseUrl = (appEnv.VITE_SUPABASE_URL ?? '').replace(/\/$/, '');
  const anonKey = appEnv.VITE_SUPABASE_ANON_KEY ?? '';
  if (!supabaseUrl.startsWith('https://') || anonKey.length < 20) {
    console.error('Supabase URL or anon key is missing. Stop.');
    process.exit(2);
  }
  await assertProvidersUsable(xaiKey, geminiKey);

  if (args.write) {
    const probe = await supabaseFetch(
      supabaseUrl,
      anonKey,
      `/rest/v1/${TABLE}?select=genre_mix&limit=1`,
    );
    if (!probe.ok) {
      const text = redactSecrets(await probe.text()).slice(0, 240);
      console.error(`genre_mix column is not writable yet (${probe.status}). Migration is not applied. ${text}`);
      process.exit(2);
    }
  }

  const listed = await supabaseFetch(
    supabaseUrl,
    anonKey,
    `/rest/v1/${TABLE}?select=movie_id,title,year,genre,plot,tagline&order=movie_id.asc`,
  );
  if (!listed.ok) {
    console.error(`Could not read ${TABLE} (${listed.status}). Stop.`);
    process.exit(2);
  }
  const rows = (await listed.json()) as Array<Record<string, unknown>>;
  const ordered: Array<{ film?: FilmInput; failure?: FilmResult }> = [];
  for (const row of rows) {
    const movieId = typeof row.movie_id === 'string' ? row.movie_id : '';
    const title = typeof row.title === 'string' ? row.title.trim() : '';
    const year = typeof row.year === 'number' ? row.year : Number.NaN;
    const genres = normalizeGenres(Array.isArray(row.genre) ? row.genre : []);
    if (!movieId || !title || !Number.isInteger(year) || genres.ok === false) {
      ordered.push({
        failure: {
          movie_id: movieId || '(missing id)',
          title: title || '(missing title)',
          year: Number.isInteger(year) ? year : 0,
          status: 'failed',
          reason: genres.ok === false ? genres.reason : 'incomplete_row',
        },
      });
      continue;
    }
    ordered.push({
      film: {
        movieId,
        title,
        year,
        genres: genres.genres,
        plot: typeof row.plot === 'string' ? row.plot : '',
        tagline: typeof row.tagline === 'string' ? row.tagline : '',
      },
    });
  }
  if (args.stability) {
    const films = ordered.flatMap((item) => (item.film ? [item.film] : []));
    await runStability(films, args.stability, xaiKey, geminiKey);
    return;
  }

  const chosen = args.limit ? ordered.slice(0, args.limit) : ordered;
  const selected = chosen.flatMap((item) => (item.film ? [item.film] : []));
  const existing = new Map<string, GenreMix | null>();
  if (args.write) {
    const ids = selected.map((film) => `"${film.movieId}"`).join(',');
    const current = await supabaseFetch(
      supabaseUrl,
      anonKey,
      `/rest/v1/${TABLE}?select=movie_id,genre_mix&movie_id=in.(${ids})`,
    );
    if (!current.ok) {
      console.error(`Could not read existing genre_mix (${current.status}). Stop.`);
      process.exit(2);
    }
    const stored = (await current.json()) as ExistingRow[];
    for (const row of stored) existing.set(row.movie_id, row.genre_mix);
  }

  const limit = createLimiter(4);
  const results: FilmResult[] = chosen.flatMap((item) => (item.failure ? [item.failure] : []));
  let fatal: FatalRunError | null = null;
  let cursor = 0;
  async function worker() {
    while (cursor < selected.length && !fatal) {
      const film = selected[cursor];
      cursor += 1;
      try {
        results.push(await processFilm(film));
      } catch (error) {
        if (error instanceof FatalRunError) {
          fatal = error;
          results.push({ movie_id: film.movieId, title: film.title, year: film.year, status: 'failed', reason: 'fatal' });
          return;
        }
        const message = redactSecrets(error instanceof Error ? error.message : 'process_failed');
        results.push({
          movie_id: film.movieId,
          title: film.title,
          year: film.year,
          status: 'failed',
          reason: message.slice(0, 180),
        });
      }
    }
  }

  /**
   * @param film 一部影片
   */
  async function processFilm(film: FilmInput): Promise<FilmResult> {
    const hash = inputHash(film);
    const stored = existing.get(film.movieId);
    if (stored?.manual_override === true) {
      console.error(`${film.movieId} skip manual_override`);
      return { movie_id: film.movieId, title: film.title, year: film.year, status: 'skipped', reason: 'manual_override' };
    }
    if (stored && stored.input_hash === hash && !args.force) {
      console.error(`${film.movieId} skip unchanged`);
      return { movie_id: film.movieId, title: film.title, year: film.year, status: 'skipped', reason: 'unchanged' };
    }

    const file = cachePath(film.movieId, args.swapOrder);
    let cached: FilmCache | null = null;
    if (!args.force) {
      try {
        const parsed = JSON.parse(await readFile(file, 'utf8')) as FilmCache;
        if (parsed.input_hash === hash) cached = parsed;
      } catch {
        cached = null;
      }
    }

    const shuffled = shuffleGenres(film.genres, film.movieId, args.swapOrder);
    const cache: FilmCache = cached ?? {
      input_hash: hash,
      movie_id: film.movieId,
      title: film.title,
      year: film.year,
      genres: film.genres,
      shuffled_genres: shuffled,
      models: {},
    };
    cache.shuffled_genres = shuffled;

    if (film.genres.length === 1) {
      cache.genre_mix = singleGenreMix(film, new Date().toISOString());
      delete cache.error;
      await writeCache(file, cache);
      if (args.write) await patchMix(film.movieId, cache.genre_mix);
      console.error(`${film.movieId} single_genre ok`);
      return { movie_id: film.movieId, title: film.title, year: film.year, status: 'ok', cache };
    }

    const prompt = buildPrompt(film, shuffled);
    const keys: Record<string, string> = {
      'grok-4.7': xaiKey,
      'gemini-3.8-flash': geminiKey,
    };
    await Promise.all(
      MODELS.map(async (model) => {
        if (!args.force && cache.models[model.name]?.ok && cache.models[model.name]?.scores) {
          console.error(`${film.movieId} ${model.name} cache`);
          return;
        }
        const scored = await scoreWithModel(model.name, keys[model.name], prompt, shuffled, limit);
        cache.models[model.name] = scored;
        console.error(
          `${film.movieId} ${model.name} ${scored.ok ? 'ok' : 'fail'} attempts=${scored.attempts} in=${scored.usage.input_tokens} out=${scored.usage.output_tokens}`,
        );
        await writeCache(file, cache);
      }),
    );
    const scores: Record<string, ScoreMap> = {};
    const versions: Record<string, string> = {};
    for (const model of MODELS) {
      const entry = cache.models[model.name];
      if (!entry?.ok || !entry.scores) {
        cache.error = entry?.error ?? `${model.name}_missing`;
        delete cache.genre_mix;
        await writeCache(file, cache);
        return {
          movie_id: film.movieId,
          title: film.title,
          year: film.year,
          status: 'failed',
          reason: cache.error,
          cache,
        };
      }
      scores[model.name] = entry.scores;
      versions[model.name] = entry.version ?? model.name;
    }
    const mix = buildDualMix(film, scores, cache.genre_mix?.generated_at ?? new Date().toISOString());
    if (!mix) {
      cache.error = 'could_not_normalize';
      delete cache.genre_mix;
      await writeCache(file, cache);
      return {
        movie_id: film.movieId,
        title: film.title,
        year: film.year,
        status: 'failed',
        reason: cache.error,
        cache,
      };
    }
    mix.models = mix.models.map((model) => ({ ...model, version: versions[model.name] ?? model.name }));
    cache.genre_mix = mix;
    delete cache.error;
    await writeCache(file, cache);

    if (args.write && cache.genre_mix) await patchMix(film.movieId, cache.genre_mix);
    console.error(`${film.movieId} ${cache.genre_mix ? 'ok' : 'fail'} confidence=${cache.genre_mix?.confidence ?? 'none'}`);
    return {
      movie_id: film.movieId,
      title: film.title,
      year: film.year,
      status: cache.genre_mix ? 'ok' : 'failed',
      reason: cache.error,
      cache,
    };
  }

  /**
   * @param movieId 影片 id
   * @param mix 要写入的对象
   */
  async function patchMix(movieId: string, mix: GenreMix) {
    const response = await supabaseFetch(
      supabaseUrl,
      anonKey,
      `/rest/v1/${TABLE}?movie_id=eq.${encodeURIComponent(movieId)}`,
      {
        method: 'PATCH',
        headers: { 'content-type': 'application/json', prefer: 'return=minimal' },
        body: JSON.stringify({ genre_mix: mix }),
      },
    );
    if (!response.ok) {
      const text = redactSecrets(await response.text()).slice(0, 180);
      throw new Error(`write_failed ${response.status} ${text}`);
    }
  }

  await Promise.all([worker(), worker()]);
  if (fatal) {
    console.error(fatal.message);
    process.exit(3);
  }

  const summary = summarize(results);
  const summaryName = args.cacheOnly ? 'full-run.json' : args.dryRun ? `dry-run-${args.limit ?? 'all'}.json` : 'write-summary.json';
  const summaryPath = path.join(CACHE_DIR, summaryName);
  await mkdir(CACHE_DIR, { recursive: true });
  await writeFile(summaryPath, `${JSON.stringify(summary, null, 2)}\n`);
  console.log(JSON.stringify({ ...summary.totals, report: summaryPath }));
}

/**
 * @param results 每部片的结果
 */
function summarize(results: FilmResult[]) {
  const totals = {
    ok: 0,
    failed: 0,
    skipped: 0,
    grok_input_tokens: 0,
    grok_output_tokens: 0,
    grok_reasoning_tokens: 0,
    gemini_input_tokens: 0,
    gemini_output_tokens: 0,
    gemini_reasoning_tokens: 0,
    cost_usd: 0,
  };
  const films = results.map((result) => {
    if (result.status === 'ok') totals.ok += 1;
    if (result.status === 'failed') totals.failed += 1;
    if (result.status === 'skipped') totals.skipped += 1;
    const models = result.cache?.models ?? {};
    const grok = models['grok-4.7']?.usage;
    const gemini = models['gemini-3.8-flash']?.usage;
    if (grok) {
      totals.grok_input_tokens += grok.input_tokens;
      totals.grok_output_tokens += grok.output_tokens;
      totals.grok_reasoning_tokens += grok.reasoning_tokens;
    }
    if (gemini) {
      totals.gemini_input_tokens += gemini.input_tokens;
      totals.gemini_output_tokens += gemini.output_tokens;
      totals.gemini_reasoning_tokens += gemini.reasoning_tokens;
    }
    return {
      movie_id: result.movie_id,
      title: result.title,
      year: result.year,
      status: result.status,
      reason: result.reason ?? null,
      genres: result.cache?.genres ?? null,
      shuffled_genres: result.cache?.shuffled_genres ?? null,
      confidence: result.cache?.genre_mix?.confidence ?? null,
      weights: result.cache?.genre_mix?.weights ?? null,
      strengths: result.cache?.genre_mix?.strengths ?? null,
      evidence: Object.fromEntries(
        MODELS.map((model) => [model.name, result.cache?.models[model.name]?.evidence ?? null]),
      ),
      usage: Object.fromEntries(MODELS.map((model) => [model.name, result.cache?.models[model.name]?.usage ?? null])),
      versions: Object.fromEntries(
        MODELS.map((model) => [model.name, result.cache?.models[model.name]?.version ?? null]),
      ),
    };
  });
  // xAI reasoning tokens are reported beside completion tokens and were larger than
  // completion on every call, so they are billed as extra output. Gemini output
  // tokens already include thought tokens.
  totals.cost_usd =
    (totals.grok_input_tokens * 2 +
      (totals.grok_output_tokens + totals.grok_reasoning_tokens) * 6) /
      1_000_000 +
    (totals.gemini_input_tokens * 0.75 + totals.gemini_output_tokens * 3.75) / 1_000_000;
  return {
    table: TABLE,
    totals,
    films,
  };
}

main().catch((error: unknown) => {
  const message = redactSecrets(error instanceof Error ? error.message : 'failed');
  console.error(message.slice(0, 300));
  process.exit(1);
});

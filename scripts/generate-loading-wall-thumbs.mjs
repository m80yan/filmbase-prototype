/**
 * 从片库 canonical 海报批处理生成 loading wall 缩略图与轻量 manifest。
 *
 * 默认 dry-run：只读片库与 Storage，不上传、不改数据库、不改 `poster_url`。
 * `--write` 才会上传派生图并写 manifest。同一 source hash 已有对应缩略图时跳过。
 *
 * 用法：
 *   node scripts/generate-loading-wall-thumbs.mjs --dry-run
 *   node scripts/generate-loading-wall-thumbs.mjs --write
 *   node scripts/generate-loading-wall-thumbs.mjs --write --movie tt0137523
 */
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createClient } from '@supabase/supabase-js';
import sharp from 'sharp';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const TABLE = 'filmbase_public_movies';
const BUCKET = 'filmbase-posters';
const MANIFEST_PATH = 'shared/loading-wall-manifest.json';
const THUMB_WIDTH = 456;
const THUMB_HEIGHT = 684;
const THUMB_PREFIX = `poster-thumb-${THUMB_WIDTH}x${THUMB_HEIGHT}`;
const THUMB_QUALITY = 78;
const MIN_POSTER_WIDTH = 114;
const MIN_POSTER_HEIGHT = 171;
const MIN_ASPECT = 0.55;
const MAX_ASPECT = 0.8;

/**
 * 读取仓库根目录 `.env`。不打印其中的值。
 *
 * @returns 环境变量表
 */
function readEnvFile() {
  const env = { ...process.env };
  try {
    const raw = readFileSync(path.join(ROOT, '.env'), 'utf8');
    for (const line of raw.split('\n')) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith('#')) continue;
      const eq = trimmed.indexOf('=');
      if (eq <= 0) continue;
      const key = trimmed.slice(0, eq).trim();
      const value = trimmed.slice(eq + 1).trim();
      if (!(key in env) || !env[key]) env[key] = value;
    }
  } catch {
    // 没有 .env 时退回进程环境。
  }
  return env;
}

/**
 * 派生缩略图一律放在 `shared/{movieId}/`，与 canonical 是否落在用户目录无关。
 * 文件名带 sourceVersion，canonical 更换后路径随之变化，旧缓存不能继续代表新图。
 *
 * @param movieId 影片 id
 * @param sourceVersion canonical 字节 hash 的前 16 位
 */
export function thumbPathForCanonical(movieId, sourceVersion) {
  const id = String(movieId ?? '').trim();
  return `shared/${id}/${THUMB_PREFIX}-${sourceVersion}.webp`;
}

/**
 * @param bytes 文件字节
 */
function sha256Hex(bytes) {
  return createHash('sha256').update(bytes).digest('hex');
}

/**
 * @param width 宽
 * @param height 高
 * @param bytes 文件大小
 */
function sizeAnomalies(width, height, bytes) {
  const issues = [];
  if (!width || !height) {
    issues.push('undecodable');
    return issues;
  }
  if (width < MIN_POSTER_WIDTH || height < MIN_POSTER_HEIGHT) {
    issues.push(`too-small:${width}x${height}`);
  }
  const aspect = width / height;
  if (aspect < MIN_ASPECT || aspect > MAX_ASPECT) {
    issues.push(`aspect:${aspect.toFixed(3)}`);
  }
  if (width < THUMB_WIDTH || height < THUMB_HEIGHT) {
    issues.push(`below-thumb-target:${width}x${height}`);
  }
  if (bytes > 8 * 1024 * 1024) {
    issues.push(`large-file:${bytes}`);
  }
  return issues;
}

/**
 * @param supabase 客户端
 * @param storagePath 对象路径
 */
async function downloadObject(supabase, storagePath) {
  const { data, error } = await supabase.storage.from(BUCKET).download(storagePath);
  if (error || !data) {
    return { ok: false, error: error?.message ?? 'empty download' };
  }
  const bytes = Buffer.from(await data.arrayBuffer());
  if (bytes.length < 1) return { ok: false, error: 'empty object' };
  return { ok: true, bytes };
}

/**
 * @param argv 进程参数
 */
function parseArgs(argv) {
  const movieFlag = argv.indexOf('--movie');
  const movieId = movieFlag >= 0 ? argv[movieFlag + 1] : null;
  // 默认 dry-run。只有显式 `--write` 且没有 `--dry-run` 时才允许上传。
  const write = argv.includes('--write') && !argv.includes('--dry-run');
  return { write, movieId, dryRun: !write };
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const env = readEnvFile();
  const supabaseUrl = (env.VITE_SUPABASE_URL ?? '').replace(/\/$/, '');
  const anonKey = env.VITE_SUPABASE_ANON_KEY ?? '';
  if (!supabaseUrl.startsWith('https://') || anonKey.length < 20) {
    console.error('Supabase URL or anon key is missing. Stop.');
    process.exit(2);
  }

  const supabase = createClient(supabaseUrl, anonKey, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
  const { error: authError } = await supabase.auth.signInAnonymously();
  if (authError) {
    console.error(`Anonymous sign-in failed: ${authError.message}`);
    process.exit(2);
  }

  let query = supabase
    .from(TABLE)
    .select('movie_id,title,year,poster_url,poster_storage_path')
    .order('movie_id', { ascending: true });
  if (args.movieId) query = query.eq('movie_id', args.movieId);
  const { data: rows, error: listError } = await query;
  if (listError) {
    console.error(`Could not read ${TABLE}: ${listError.message}`);
    process.exit(2);
  }

  const movies = rows ?? [];
  const existingManifestDownload = await downloadObject(supabase, MANIFEST_PATH);
  /** @type {{ items?: Array<Record<string, unknown>> }} */
  let existingManifest = { items: [] };
  if (existingManifestDownload.ok) {
    try {
      existingManifest = JSON.parse(existingManifestDownload.bytes.toString('utf8'));
    } catch {
      existingManifest = { items: [] };
    }
  }
  const existingById = new Map(
    (existingManifest.items ?? [])
      .filter((item) => item && typeof item.id === 'string')
      .map((item) => [item.id, item]),
  );

  const canonicalPaths = movies
    .map((row) => (row.poster_storage_path ?? '').trim())
    .filter(Boolean);
  const canonicalPathSet = new Set(canonicalPaths);
  const thumbPathCounts = new Map();

  const report = {
    mode: args.dryRun ? 'dry-run' : 'write',
    movieCount: movies.length,
    canonicalNonEmpty: 0,
    canonicalMissing: [],
    externalOnly: [],
    expectedGenerate: [],
    skipExisting: [],
    conflicts: [],
    existingThumbObjects: [],
    sizeAnomalies: [],
    downloadFailures: [],
    writeFailures: [],
    generated: [],
    estimatedThumbBytesTotal: 0,
    chosenThumb: { width: THUMB_WIDTH, height: THUMB_HEIGHT, format: 'webp', quality: THUMB_QUALITY },
  };

  const nextItems = [];

  for (const row of movies) {
    const id = String(row.movie_id ?? '').trim();
    const title = String(row.title ?? '').trim();
    const year = typeof row.year === 'number' ? row.year : 0;
    const canonicalPath = (row.poster_storage_path ?? '').trim();
    const posterUrl = (row.poster_url ?? '').trim();

    if (!canonicalPath) {
      report.canonicalMissing.push({ id, title, year, hasExternalPosterUrl: Boolean(posterUrl) });
      if (posterUrl) report.externalOnly.push({ id, title, year });
      continue;
    }
    report.canonicalNonEmpty += 1;

    const downloaded = await downloadObject(supabase, canonicalPath);
    if (!downloaded.ok) {
      report.downloadFailures.push({ id, canonicalPath, error: downloaded.error });
      continue;
    }

    const sourceHash = sha256Hex(downloaded.bytes);
    const sourceVersion = sourceHash.slice(0, 16);
    const thumbPath = thumbPathForCanonical(id, sourceVersion);
    thumbPathCounts.set(thumbPath, (thumbPathCounts.get(thumbPath) ?? 0) + 1);
    if (canonicalPathSet.has(thumbPath) || thumbPath === canonicalPath) {
      report.conflicts.push({ id, canonicalPath, thumbPath, reason: 'thumb-path-equals-canonical' });
    }
    let width = 0;
    let height = 0;
    let format = '';
    try {
      const meta = await sharp(downloaded.bytes, { failOn: 'none' }).metadata();
      width = meta.width ?? 0;
      height = meta.height ?? 0;
      format = meta.format ?? '';
    } catch (error) {
      report.sizeAnomalies.push({
        id,
        canonicalPath,
        issues: ['undecodable'],
        error: error instanceof Error ? error.message : String(error),
      });
      continue;
    }

    const issues = sizeAnomalies(width, height, downloaded.bytes.length);
    if (issues.length > 0) {
      report.sizeAnomalies.push({
        id,
        title,
        canonicalPath,
        width,
        height,
        format,
        bytes: downloaded.bytes.length,
        issues,
      });
    }

    const existingThumb = await downloadObject(supabase, thumbPath);
    if (existingThumb.ok) {
      report.existingThumbObjects.push({
        id,
        thumbPath,
        bytes: existingThumb.bytes.length,
      });
      if (thumbPath === canonicalPath || canonicalPathSet.has(thumbPath)) {
        report.conflicts.push({
          id,
          canonicalPath,
          thumbPath,
          reason: 'existing-thumb-path-collides-with-canonical',
        });
      }
    }
    const previous = existingById.get(id);
    const sameHash =
      existingThumb.ok &&
      previous &&
      previous.sourceHash === sourceHash &&
      previous.thumbPath === thumbPath &&
      previous.canonicalPath === canonicalPath;

    const item = {
      id,
      imdbId: id,
      title,
      year,
      canonicalPath,
      thumbPath,
      sourceHash,
      sourceVersion,
      thumbWidth: THUMB_WIDTH,
      thumbHeight: THUMB_HEIGHT,
      thumbBytes: existingThumb.ok ? existingThumb.bytes.length : 0,
      format: 'webp',
    };

    if (sameHash) {
      report.skipExisting.push({
        id,
        thumbPath,
        sourceVersion: item.sourceVersion,
        thumbBytes: existingThumb.bytes.length,
      });
      report.estimatedThumbBytesTotal += existingThumb.bytes.length;
      nextItems.push(item);
      continue;
    }

    let estimatedThumbBytes = 0;
    try {
      const thumbBytes = await sharp(downloaded.bytes, { failOn: 'none' })
        .rotate()
        .resize(THUMB_WIDTH, THUMB_HEIGHT, { fit: 'cover', position: 'centre' })
        .webp({ quality: THUMB_QUALITY })
        .toBuffer();
      estimatedThumbBytes = thumbBytes.length;
      report.estimatedThumbBytesTotal += estimatedThumbBytes;

      report.expectedGenerate.push({
        id,
        title,
        canonicalPath,
        thumbPath,
        width,
        height,
        format,
        bytes: downloaded.bytes.length,
        estimatedThumbBytes,
        sourceVersion: item.sourceVersion,
        reason: existingThumb.ok ? 'source-hash-changed-or-manifest-mismatch' : 'thumb-missing',
      });

      item.thumbBytes = estimatedThumbBytes;
      if (args.dryRun) {
        nextItems.push(item);
        continue;
      }

      const { error: uploadError } = await supabase.storage.from(BUCKET).upload(thumbPath, thumbBytes, {
        contentType: 'image/webp',
        upsert: true,
      });
      if (uploadError) throw uploadError;
      item.thumbBytes = thumbBytes.length;
      report.generated.push({
        id,
        thumbPath,
        bytes: thumbBytes.length,
        sourceVersion: item.sourceVersion,
      });
      nextItems.push(item);
    } catch (error) {
      report.writeFailures.push({
        id,
        thumbPath,
        error: error instanceof Error ? error.message : String(error),
      });
    }
  }

  for (const [thumbPath, count] of thumbPathCounts) {
    if (count > 1) {
      report.conflicts.push({ thumbPath, count, reason: 'duplicate-thumb-path' });
    }
  }

  const blocking =
    report.conflicts.length > 0 ||
    report.downloadFailures.length > 0 ||
    report.writeFailures.length > 0;

  if (!args.dryRun && !blocking && !args.movieId) {
    const manifest = {
      version: 1,
      generatedAt: new Date().toISOString(),
      thumbWidth: THUMB_WIDTH,
      thumbHeight: THUMB_HEIGHT,
      format: 'webp',
      itemCount: nextItems.length,
      items: nextItems,
    };
    const body = Buffer.from(`${JSON.stringify(manifest, null, 2)}\n`, 'utf8');
    const { error: manifestError } = await supabase.storage.from(BUCKET).upload(MANIFEST_PATH, body, {
      contentType: 'application/json',
      upsert: true,
    });
    if (manifestError) {
      report.writeFailures.push({ id: 'manifest', thumbPath: MANIFEST_PATH, error: manifestError.message });
    } else {
      report.manifestUploaded = { path: MANIFEST_PATH, itemCount: nextItems.length };
    }
  } else if (!args.dryRun && args.movieId && report.writeFailures.length === 0 && nextItems.length === 1) {
    const merged = [...(existingManifest.items ?? []).filter((item) => item.id !== nextItems[0].id), nextItems[0]];
    merged.sort((a, b) => String(a.id).localeCompare(String(b.id)));
    const manifest = {
      version: 1,
      generatedAt: new Date().toISOString(),
      thumbWidth: THUMB_WIDTH,
      thumbHeight: THUMB_HEIGHT,
      format: 'webp',
      itemCount: merged.length,
      items: merged,
    };
    const body = Buffer.from(`${JSON.stringify(manifest, null, 2)}\n`, 'utf8');
    const { error: manifestError } = await supabase.storage.from(BUCKET).upload(MANIFEST_PATH, body, {
      contentType: 'application/json',
      upsert: true,
    });
    if (manifestError) {
      report.writeFailures.push({ id: 'manifest', thumbPath: MANIFEST_PATH, error: manifestError.message });
    } else {
      report.manifestUploaded = { path: MANIFEST_PATH, itemCount: merged.length };
    }
  }

  const summary = {
    mode: report.mode,
    movieCount: report.movieCount,
    canonicalNonEmpty: report.canonicalNonEmpty,
    canonicalMissing: report.canonicalMissing.length,
    externalOnly: report.externalOnly.length,
    expectedGenerate: report.expectedGenerate.length,
    skipExisting: report.skipExisting.length,
    conflicts: report.conflicts.length,
    existingThumbObjects: report.existingThumbObjects.length,
    estimatedThumbBytesTotal: report.estimatedThumbBytesTotal,
    sizeAnomalies: report.sizeAnomalies.length,
    downloadFailures: report.downloadFailures.length,
    generated: report.generated.length,
    writeFailures: report.writeFailures.length,
    blocking:
      report.conflicts.length > 0 ||
      report.downloadFailures.length > 0 ||
      report.writeFailures.length > 0,
    chosenThumb: report.chosenThumb,
  };

  console.log(JSON.stringify({ summary, report }, null, 2));
  if (summary.blocking) process.exit(1);
}

const isDirectRun = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isDirectRun) {
  main().catch((error) => {
    console.error(error instanceof Error ? error.message : String(error));
    process.exit(1);
  });
}

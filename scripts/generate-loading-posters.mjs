import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import path from 'node:path';

const root = process.cwd();
const source = readFileSync(path.join(root, 'src/constants.ts'), 'utf8');
const pattern =
  /id:\s*(['"])(.*?)\1,\s*title:\s*(['"])([\s\S]*?)\3,\s*year:\s*(\d+)[\s\S]*?posterUrl:\s*(['"])(.*?)\6/g;
const movies = [];
for (const match of source.matchAll(pattern)) {
  movies.push({
    id: match[2],
    title: match[4],
    year: Number(match[5]),
    posterUrl: match[7],
  });
}

if (movies.length < 20) {
  console.error(`Expected the local library, found ${movies.length} movies.`);
  process.exit(1);
}

/**
 * 把片名收成稳定的文件名。
 *
 * @param title 片名
 * @param year 年份
 */
function slug(title, year) {
  const base = title
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
  return `${base}-${year}`;
}

const posterDir = path.join(root, 'public/loading-library/posters');
const dataDir = path.join(root, 'public/loading-library/data');
mkdirSync(posterDir, { recursive: true });
mkdirSync(dataDir, { recursive: true });

const manifest = [];
for (const movie of movies) {
  const id = slug(movie.title, movie.year);
  const file = path.join(posterDir, `${id}.jpg`);
  const download = spawnSync(
    'curl',
    ['-fsSL', '--max-time', '25', '-o', `${file}.src`, movie.posterUrl],
    { stdio: 'inherit' },
  );
  if (download.status !== 0) {
    console.warn(`Skip ${movie.title}: download failed`);
    continue;
  }
  const resized = spawnSync(
    'sips',
    ['-s', 'format', 'jpeg', '-z', '171', '114', `${file}.src`, '--out', file],
    { stdio: 'inherit' },
  );
  if (resized.status !== 0) {
    console.warn(`Skip ${movie.title}: resize failed`);
    continue;
  }
  manifest.push({
    id,
    image: `/loading-library/posters/${id}.jpg`,
    title: movie.title,
    year: movie.year,
  });
}

if (manifest.length < 20) {
  console.error(`Only generated ${manifest.length} thumbnails.`);
  process.exit(1);
}

writeFileSync(path.join(dataDir, 'loading-posters.json'), `${JSON.stringify(manifest, null, 2)}\n`);
console.log(`Wrote ${manifest.length} loading posters at 114×171.`);

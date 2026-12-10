import { readdirSync, statSync } from 'node:fs';
import path from 'node:path';

const assetsDir = path.resolve('dist/assets');
const files = readdirSync(assetsDir);
const initialJs = files.filter((name) => name.startsWith('index-') && name.endsWith('.js'));
if (initialJs.length !== 1) {
  console.error(`Expected one initial JS bundle, found ${initialJs.join(', ') || 'none'}.`);
  process.exit(1);
}

const initialBytes = statSync(path.join(assetsDir, initialJs[0])).size;
const budgetBytes = 760 * 1024;
if (initialBytes > budgetBytes) {
  console.error(`Initial JS ${initialJs[0]} is ${initialBytes} bytes, over ${budgetBytes}.`);
  process.exit(1);
}

const filmDnaChunk = files.find((name) => name.includes('FilmDna') || name.includes('filmDna'));
console.log(
  `Initial JS ${initialJs[0]} ${initialBytes} bytes. Film DNA chunk: ${filmDnaChunk ?? 'not found by name'}.`,
);

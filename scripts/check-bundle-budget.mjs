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
/** 返工前把预算写成当时的 760KB，等于锁死现状。这里改成必须严格小于那次体积。 */
const rejectedStatusQuoBytes = 760 * 1024;
/** 预告片和编辑仍在 App.tsx 里。拆出去之后的目标是 640KB。 */
const trailerEditSplitTargetBytes = 640 * 1024;
if (initialBytes >= rejectedStatusQuoBytes) {
  console.error(
    `Initial JS ${initialJs[0]} is ${initialBytes} bytes, not under the rejected ${rejectedStatusQuoBytes} byte ceiling. Trailer/edit split target is ${trailerEditSplitTargetBytes} bytes.`,
  );
  process.exit(1);
}

const filmDnaChunk = files.find((name) => name.includes('FilmDna') || name.includes('filmDna'));
console.log(
  `Initial JS ${initialJs[0]} ${initialBytes} bytes, under ${rejectedStatusQuoBytes}. Trailer/edit split target: ${trailerEditSplitTargetBytes}. Film DNA chunk: ${filmDnaChunk ?? 'not found by name'}.`,
);

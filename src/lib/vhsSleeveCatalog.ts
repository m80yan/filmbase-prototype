/**
 * VHS 3D 原型硬编码封套目录。图片只保留 videotapes.io CDN 外链，不下载、不转托管。
 * 每部影片以 `versions` 数组承载多版本封套记录（各自 spreadUrl / region / caseType / folds / label）；
 * 地区与 caseType 均预留待用户确认，不编造值；本轮单条版本不渲染版本切换 UI。
 */

import { vhsDefaultFoldsForCaseType, type VhsCaseType } from './vhsBoxGeometry';

export type VhsSleeveVersion = {
  spreadUrl: string;
  region: string;
  label: string;
  /** 盒型预留字段（clamshell / slipcase）；未知时留空，渲染默认 clamshell。 */
  caseType?: VhsCaseType;
  /** 展开图从左到右：back | spine | front。 */
  folds: { left: number; right: number; source: 'measured' | 'estimated' };
  width: number;
  height: number;
  source: 'videotapes.io';
};

export type VhsFilmCatalogEntry = {
  title: string;
  year: number;
  /** 同一片不同版本封套列表；默认展示第 0 条（待有第二条数据时再加切换 UI）。 */
  versions: readonly VhsSleeveVersion[];
};

/** 供 3D 查看器与侧栏消费的单条封套记录（附带片名与年份）。 */
export type VhsSleeveRecord = VhsSleeveVersion & {
  title: string;
  year: number;
};

/** 源码提取 slipcase 默认折线（宽 108、厚 26 mm，left ≈ 0.446，right ≈ 0.554）。 */
export const VHS_SLIPCASE_FOLDS = {
  ...vhsDefaultFoldsForCaseType('slipcase'),
  source: 'estimated' as const,
};

/** 源码提取 clamshell 默认折线（宽 120、厚 27 mm，left ≈ 0.449，right ≈ 0.551）。 */
export const VHS_CLAMSHELL_FOLDS = {
  ...vhsDefaultFoldsForCaseType('clamshell'),
  source: 'estimated' as const,
};

/**
 * 本轮 4 部手动复制链接，各含 1 条 version 记录。保留按展开图实测的折线值；region 与 caseType 留空不编造。
 */
export const VHS_SLEEVE_CATALOG: readonly VhsFilmCatalogEntry[] = [
  {
    title: 'A Clockwork Orange',
    year: 1971,
    versions: [
      {
        region: '',
        label: '',
        spreadUrl:
          'https://covers.videotapes.io/sleeves/28ea64e4-249e-49d5-9d05-a2a6a588f7ad/d4af9d2a/spread.jpg',
        source: 'videotapes.io',
        folds: { left: 0.448, right: 0.554, source: 'estimated' },
        width: 1585,
        height: 1138,
      },
    ],
  },
  {
    title: 'Akira',
    year: 1988,
    versions: [
      {
        region: '',
        label: '',
        spreadUrl:
          'https://covers.videotapes.io/sleeves/ec2a59d6-10c0-47b1-a92c-147379abee42/836c7580/spread.jpg',
        source: 'videotapes.io',
        folds: { left: 0.454, right: 0.557, source: 'measured' },
        width: 2989,
        height: 2239,
      },
    ],
  },
  {
    title: 'American Beauty',
    year: 1999,
    versions: [
      {
        region: '',
        label: '',
        spreadUrl:
          'https://covers.videotapes.io/sleeves/c165226c-7e73-4eb7-9a1f-efd7154c1a59/5e841dfa/spread.jpg',
        source: 'videotapes.io',
        folds: { left: 0.453, right: 0.544, source: 'measured' },
        width: 1586,
        height: 1130,
      },
    ],
  },
  {
    title: 'American History X',
    year: 1998,
    versions: [
      {
        region: '',
        label: '',
        spreadUrl:
          'https://covers.videotapes.io/sleeves/187f24ba-0e42-4b83-adb0-22102a8f25f1/ae200b46/spread.jpg',
        source: 'videotapes.io',
        folds: { left: 0.447, right: 0.557, source: 'measured' },
        width: 1586,
        height: 1213,
      },
    ],
  },
];

/**
 * 按片名（大小写不敏感）和年份查找影片目录项（含全部 versions）。
 *
 * @param title 片库片名
 * @param year 片库年份
 * @param catalog 可选自定义目录（供单测注入多版本用例）
 */
export function findVhsCatalogEntry(
  title: string | null | undefined,
  year: number | null | undefined,
  catalog: readonly VhsFilmCatalogEntry[] = VHS_SLEEVE_CATALOG,
): VhsFilmCatalogEntry | null {
  const needle = title?.trim().toLowerCase() ?? '';
  if (!needle || year == null || !Number.isFinite(year)) return null;
  return (
    catalog.find(
      (entry) => entry.title.toLowerCase() === needle && entry.year === year,
    ) ?? null
  );
}

/**
 * 返回某影片的全部封套版本记录列表；无条目或 versions 为空时返回空数组。
 *
 * @param title 片库片名
 * @param year 片库年份
 * @param catalog 可选自定义目录
 */
export function findVhsSleeveVersions(
  title: string | null | undefined,
  year: number | null | undefined,
  catalog: readonly VhsFilmCatalogEntry[] = VHS_SLEEVE_CATALOG,
): readonly VhsSleeveRecord[] {
  const entry = findVhsCatalogEntry(title, year, catalog);
  if (!entry || entry.versions.length === 0) return [];
  return entry.versions.map((version) => ({
    title: entry.title,
    year: entry.year,
    ...version,
  }));
}

/**
 * 按片名（大小写不敏感）和年份查找指定版本的封套（默认第 0 条）。没有条目则返回 null，Preview 不给入口。
 *
 * @param title 片库片名
 * @param year 片库年份
 * @param versionIndex 版本索引（默认 0）
 * @param catalog 可选自定义目录
 */
export function findVhsSleeve(
  title: string | null | undefined,
  year: number | null | undefined,
  versionIndex = 0,
  catalog: readonly VhsFilmCatalogEntry[] = VHS_SLEEVE_CATALOG,
): VhsSleeveRecord | null {
  const versions = findVhsSleeveVersions(title, year, catalog);
  if (versionIndex < 0 || versionIndex >= versions.length) return null;
  return versions[versionIndex] ?? null;
}

/**
 * CDN 只给 videotapes.io 源放 CORS。开发 / preview 走同源代理，目录里仍存原始外链。
 *
 * @param spreadUrl 目录中的 spread 外链
 */
export function vhsSpreadTextureUrl(spreadUrl: string): string {
  try {
    const parsed = new URL(spreadUrl);
    if (parsed.hostname === 'covers.videotapes.io') {
      return `/vhs-covers${parsed.pathname}`;
    }
  } catch {
    // 非法 URL 原样返回，让加载失败走 fallback。
  }
  return spreadUrl;
}

/**
 * 3D 态 Preview Header 文案：有地区写 `Title - 年份 - 地区`，地区为空时只写 `Title - 年份`。
 *
 * @param title 片名
 * @param year 年份
 * @param region 地区缩写（如 USA / UK / EU），空字符串时省略
 */
export function vhsPreviewHeaderLabel(
  title: string,
  year: number,
  region?: string | null,
): string {
  const normalizedRegion = region?.trim() ?? '';
  return normalizedRegion ? `${title} - ${year} - ${normalizedRegion}` : `${title} - ${year}`;
}

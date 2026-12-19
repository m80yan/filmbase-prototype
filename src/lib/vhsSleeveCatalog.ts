/**
 * VHS 3D 原型硬编码封套目录。图片只保留 videotapes.io CDN 外链，不下载、不转托管。
 * 地区字段等用户确认后再填；出处统一标注 videotapes.io。
 */

export type VhsSleeveRecord = {
  title: string;
  year: number;
  region: string;
  label: string;
  spreadUrl: string;
  source: 'videotapes.io';
  /** 展开图从左到右：back | spine | front。 */
  folds: { left: number; right: number; source: 'measured' | 'estimated' };
  width: number;
  height: number;
};

/** 真实标准 VHS 封套默认折线（宽 102、厚 25 mm，总展开宽 229 mm）。 */
export const VHS_SLIPCASE_FOLDS = {
  left: 102 / (2 * 102 + 25),
  right: (102 + 25) / (2 * 102 + 25),
  source: 'estimated' as const,
};

/**
 * 本轮 4 部手动复制链接。三条 thumb1200 已 curl 换成 spread.jpg。
 * folds 除白底的 A Clockwork Orange 维持对称估算外，其余三部按展开图实测折痕对齐。
 */
export const VHS_SLEEVE_CATALOG: readonly VhsSleeveRecord[] = [
  {
    title: 'A Clockwork Orange',
    year: 1971,
    region: '',
    label: '',
    spreadUrl:
      'https://covers.videotapes.io/sleeves/28ea64e4-249e-49d5-9d05-a2a6a588f7ad/d4af9d2a/spread.jpg',
    source: 'videotapes.io',
    folds: { left: 0.448, right: 0.554, source: 'estimated' },
    width: 1585,
    height: 1138,
  },
  {
    title: 'Akira',
    year: 1988,
    region: '',
    label: '',
    spreadUrl:
      'https://covers.videotapes.io/sleeves/ec2a59d6-10c0-47b1-a92c-147379abee42/836c7580/spread.jpg',
    source: 'videotapes.io',
    folds: { left: 0.454, right: 0.557, source: 'measured' },
    width: 2989,
    height: 2239,
  },
  {
    title: 'American Beauty',
    year: 1999,
    region: '',
    label: '',
    spreadUrl:
      'https://covers.videotapes.io/sleeves/c165226c-7e73-4eb7-9a1f-efd7154c1a59/5e841dfa/spread.jpg',
    source: 'videotapes.io',
    folds: { left: 0.453, right: 0.544, source: 'measured' },
    width: 1586,
    height: 1130,
  },
  {
    title: 'American History X',
    year: 1998,
    region: '',
    label: '',
    spreadUrl:
      'https://covers.videotapes.io/sleeves/187f24ba-0e42-4b83-adb0-22102a8f25f1/ae200b46/spread.jpg',
    source: 'videotapes.io',
    folds: { left: 0.447, right: 0.557, source: 'measured' },
    width: 1586,
    height: 1213,
  },
];

/**
 * 按片名（大小写不敏感）和年份查找封套。没有条目则返回 null，Preview 不给入口。
 *
 * @param title 片库片名
 * @param year 片库年份
 */
export function findVhsSleeve(
  title: string | null | undefined,
  year: number | null | undefined,
): VhsSleeveRecord | null {
  const needle = title?.trim().toLowerCase() ?? '';
  if (!needle || year == null || !Number.isFinite(year)) return null;
  return (
    VHS_SLEEVE_CATALOG.find(
      (sleeve) => sleeve.title.toLowerCase() === needle && sleeve.year === year,
    ) ?? null
  );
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

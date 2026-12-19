/**
 * 公开 Storage 地址可直接展示，也不应被当成会过期的签名地址。
 *
 * @param url 当前海报地址
 */
export function isPublicStoragePosterUrl(url: string | undefined): boolean {
  return (url ?? '').includes('/storage/v1/object/public/');
}

/**
 * 签名地址会过期，不能当成持久海报，也不能盖过外链兜底的判断。
 *
 * @param url 当前海报地址
 */
export function isSignedStoragePosterUrl(url: string | undefined): boolean {
  return (url ?? '').includes('/storage/v1/object/sign/');
}

/**
 * 有 Storage 路径时优先展示公开地址。路径为空、公开图加载失败时才用外链。
 *
 * @param input 当前地址、外链兜底、路径和失败状态
 */
export function resolvePosterDisplayUrl(input: {
  posterUrl: string;
  posterExternalUrl?: string;
  hasStoragePath: boolean;
  signFailed: boolean;
  signedImageFailed: boolean;
}): string {
  const rawExternal = input.posterExternalUrl?.trim() ?? '';
  const posterUrl = input.posterUrl.trim();
  const storageUrl =
    isPublicStoragePosterUrl(posterUrl) || isSignedStoragePosterUrl(posterUrl) ? posterUrl : '';
  const external = rawExternal || (storageUrl ? '' : posterUrl);
  if (!input.hasStoragePath) return external;
  if (input.signFailed || input.signedImageFailed) return external;
  return storageUrl;
}

/**
 * 海报槽该画图片、加载标记，还是失败占位。
 * 有 storage 路径但还没有 URL 时必须是加载，不能留空。
 *
 * @param input 当前海报地址、是否来自 Storage、图片是否失败、是否还在补元数据
 */
export function posterFrameMode(input: {
  posterUrl: string;
  hasStoragePath: boolean;
  imageFailed: boolean;
  isMetadataPending?: boolean;
}): 'image' | 'loading' | 'fallback' {
  const url = input.posterUrl.trim();
  if (url && !input.imageFailed) return 'image';
  if (input.isMetadataPending || (input.hasStoragePath && !input.imageFailed)) return 'loading';
  return 'fallback';
}

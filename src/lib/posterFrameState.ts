/** 同一张 Storage 海报最多签名次数。未登录的尝试不计数。 */
export const POSTER_SIGN_ATTEMPT_LIMIT = 3;

/**
 * 签名地址会过期，不能当成持久海报，也不能盖过外链兜底的判断。
 *
 * @param url 当前海报地址
 */
export function isSignedStoragePosterUrl(url: string | undefined): boolean {
  return (url ?? '').includes('/storage/v1/object/sign/');
}

/**
 * 有 Storage 路径时只展示签名地址。路径为空、签名失败，或签名图加载失败时才用外链。
 * 正在签名且还没有签名地址时返回空字符串，让海报槽保持加载，而不是先画出小图。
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
  const external = rawExternal || (isSignedStoragePosterUrl(input.posterUrl) ? '' : input.posterUrl.trim());
  const signed = isSignedStoragePosterUrl(input.posterUrl) ? input.posterUrl.trim() : '';
  if (!input.hasStoragePath) return external;
  if (input.signFailed || input.signedImageFailed) return external;
  return signed;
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

/**
 * 匿名登录完成前不允许签名，也不增加失败次数。
 *
 * @param attempts 已经发出的签名次数
 * @param hasAuth 匿名会话是否已经就绪
 */
export function canSignPoster(attempts: number, hasAuth: boolean): boolean {
  if (!hasAuth) return false;
  return attempts < POSTER_SIGN_ATTEMPT_LIMIT;
}

/**
 * 只有真正发出请求才增加次数。登录未就绪时次数保持不变。
 *
 * @param attempts 当前次数
 * @param hasAuth 匿名会话是否已经就绪
 * @param startedRequest 这次是否真的调用了签名接口
 */
export function nextSignAttempt(attempts: number, hasAuth: boolean, startedRequest: boolean): number {
  if (!hasAuth || !startedRequest) return attempts;
  return attempts + 1;
}

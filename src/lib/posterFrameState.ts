/** 同一张 Storage 海报最多签名次数。未登录的尝试不计数。 */
export const POSTER_SIGN_ATTEMPT_LIMIT = 3;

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

import type { Movie } from '../types';
import { LOADING_WALL_POSTERS_BUCKET } from './loadingWallThumb';

/**
 * 把 Storage 对象路径拼成公开读 URL。不登录、不签名。
 *
 * @param storagePath `poster_storage_path` 或 thumb / manifest 路径
 */
export function posterPublicUrl(storagePath: string): string {
  const base = String(import.meta.env.VITE_SUPABASE_URL ?? '').replace(/\/$/, '');
  const trimmed = storagePath.trim().replace(/^\/+/, '');
  if (!base || !trimmed) return '';
  const encoded = trimmed
    .split('/')
    .map((segment) => encodeURIComponent(segment))
    .join('/');
  return `${base}/storage/v1/object/public/${LOADING_WALL_POSTERS_BUCKET}/${encoded}`;
}

/**
 * 有 Storage 路径时，把展示地址换成公开 URL。
 *
 * @param movie 当前影片
 */
export function withPublicPosterUrl(movie: Movie): Movie {
  const path = movie.posterStoragePath?.trim() ?? '';
  if (!path) return movie;
  const publicUrl = posterPublicUrl(path);
  if (!publicUrl) return movie;
  return { ...movie, posterUrl: publicUrl };
}

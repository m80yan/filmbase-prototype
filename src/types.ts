import type { GenreMixView } from './lib/genreMixView';

/** 与 `filmbase_*` 表 `cast_details` JSON 及 Edge enrich 返回结构一致。 */
export type MovieCastDetail = { name: string; character: string };

export interface Movie {
  id: string;
  title: string;
  year: number;
  genre: string[];
  imdbRating: number;
  rottenTomatoes: number;
  personalRating: number;
  posterUrl: string;
  /**
   * 库里的外链海报。有 `posterStoragePath` 时不作为首选；
   * 签名失败或签名图加载失败时才回退到这里。不写回数据库。
   */
  posterExternalUrl?: string;
  /**
   * 当海报来自 Supabase Storage 私有 bucket 时，保存真实 storage 路径。
   * 展示时优先把该路径签成 `posterUrl`；外链只留在 `posterExternalUrl`。
   */
  posterStoragePath?: string;
  badge?: string;
  isFavorite: boolean;
  director: string;
  language: string;
  runtime: string;
  cast: string[];
  trailerUrl: string;
  dateAdded?: string | number;
  isRecentlyAdded?: boolean;

  /** 以下字段来自 enrich / DB；旧 seed 可无。 */
  contentRating?: string;
  plot?: string;
  writer?: string;
  tagline?: string;
  releaseDate?: string;
  countryOfOrigin?: string;
  alsoKnownAs?: string[];
  productionCompanies?: string[];
  boxOffice?: string;
  castDetails?: MovieCastDetail[];
  /**
   * 仅客户端 UI：搜索快加后 enrich 尚未完成时为 true；与 DB 无关。
   */
  isMetadataPending?: boolean;
  /**
   * 来自 `enrich-movie-from-imdb`（`movie` | `tv`）。当前 `filmbase_*` 表无对应列，不落库；刷新后可能缺失。
   */
  mediaType?: 'movie' | 'tv';
  /**
   * 公共片库 `genre_mix` 收成的权重和置信度。没有、为空或形状不对时缺省。
   */
  genreMix?: GenreMixView;
}

export type FilterType = 'genre' | 'year' | 'rating';
